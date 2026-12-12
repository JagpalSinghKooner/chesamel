import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

// #586: a plain `gh` call on the job token (1,000 calls an hour for the whole
// repository, #435) waits out GitHub's API limit instead of failing, through
// .github/actions/gh-api-limit, and CI's Preview wait polls every 60 seconds.

const WRAPPER = resolve('.github/actions/gh-api-limit/gh.sh');
const NOW = 1_000_000;

interface Attempt {
  code?: number;
  out?: string;
  err?: string;
}

/** Runs the wrapper against a fake gh that answers each attempt in turn. */
// `limit` is the token's core limit the rate_limit read prints: 1,000 (the job
// token) unless a test says otherwise; null prints none (#790).
function run(args: string[], attempts: Attempt[], opts: { reset?: number | 'unreadable'; limit?: number | null; maxMinutes?: number; input?: string } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'gh-api-limit-'));
  const bin = join(dir, 'bin');
  spawnSync('mkdir', ['-p', bin]);
  attempts.forEach((a, i) => {
    writeFileSync(join(dir, `${i + 1}.code`), String(a.code ?? 0));
    writeFileSync(join(dir, `${i + 1}.out`), a.out ?? '');
    writeFileSync(join(dir, `${i + 1}.err`), a.err ?? '');
  });
  const limit = opts.limit === undefined ? 1000 : opts.limit;
  if (opts.reset !== undefined && opts.reset !== 'unreadable') writeFileSync(join(dir, 'reset'), `${opts.reset}${limit === null ? '' : ` ${limit}`}\n`);
  const fakeGh = join(dir, 'gh-real');
  writeFileSync(
    fakeGh,
    [
      '#!/usr/bin/env bash',
      'echo "$*" >> "$FAKE/calls"',
      'if [ "$1 $2" = "api rate_limit" ]; then [ -f "$FAKE/reset" ] || exit 1; cat "$FAKE/reset"; exit 0; fi',
      'n=$(( $(cat "$FAKE/count" 2>/dev/null || echo 0) + 1 )); echo "$n" > "$FAKE/count"',
      'case " $* " in *" --input - "*) cat > "$FAKE/$n.in" ;; esac',
      'cat "$FAKE/$n.out"; cat "$FAKE/$n.err" >&2; exit "$(cat "$FAKE/$n.code")"',
      '',
    ].join('\n'),
    { mode: 0o755 },
  );
  writeFileSync(join(bin, 'sleep'), '#!/usr/bin/env bash\necho "$1" >> "$FAKE/slept"\n', { mode: 0o755 });
  const res = spawnSync('bash', [WRAPPER, ...args], {
    encoding: 'utf8',
    input: opts.input ?? '',
    env: {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      FAKE: dir,
      GH_API_LIMIT_REAL: fakeGh,
      GH_API_LIMIT_NOW: String(NOW),
      GH_API_LIMIT_MAX_MINUTES: String(opts.maxMinutes ?? 60),
    },
  });
  const read = (f: string) => (existsSync(join(dir, f)) ? readFileSync(join(dir, f), 'utf8') : '');
  return {
    code: res.status,
    stdout: res.stdout,
    stderr: res.stderr,
    calls: read('calls').split('\n').filter(Boolean),
    slept: read('slept').split('\n').filter(Boolean).map(Number),
    stdinOf: (n: number) => read(`${n}.in`),
  };
}

const PRIMARY = { code: 1, out: '{"message":"API rate limit exceeded for installation ID 1."}', err: 'gh: API rate limit exceeded for installation ID 1. (HTTP 403)\n' };
const SECONDARY = { code: 1, out: '{"message":"You have exceeded a secondary rate limit."}', err: 'gh: You have exceeded a secondary rate limit. (HTTP 403)\n' };

test('a call that succeeds passes through untouched, once', () => {
  const r = run(['api', 'repos/x/y'], [{ out: '{"ok":1}\n', err: 'note\n' }]);
  expect(r).toMatchObject({ code: 0, stdout: '{"ok":1}\n', stderr: 'note\n', slept: [] });
  expect(r.calls).toEqual(['api repos/x/y']);
});

test('another error passes through with its code, never retried', () => {
  const r = run(['api', 'repos/x/y'], [{ code: 1, out: '{"message":"Not Found"}', err: 'gh: Not Found (HTTP 404)\n' }]);
  expect(r).toMatchObject({ code: 1, stdout: '{"message":"Not Found"}', stderr: 'gh: Not Found (HTTP 404)\n', slept: [] });
  expect(r.calls).toHaveLength(1);
});

test('a successful call whose output names the limit is not a refusal', () => {
  const r = run(['api', 'repos/x/y/issues'], [{ out: '[{"title":"API rate limit exceeded"}]' }]);
  expect(r).toMatchObject({ code: 0, stdout: '[{"title":"API rate limit exceeded"}]', slept: [] });
});

test('the API limit: waits until the reset plus 5 seconds, then tries once more and prints only that answer', () => {
  const r = run(['api', 'repos/x/y'], [PRIMARY, { out: 'fresh\n' }], { reset: NOW + 100 });
  expect(r.code).toBe(0);
  expect(r.stdout).toBe('fresh\n');
  expect(r.slept).toEqual([105]);
  expect(r.calls).toEqual(['api repos/x/y', expect.stringMatching(/^api rate_limit --jq /), 'api repos/x/y']);
  expect(r.stderr).toContain("::notice::gh api repos/x/y: refused for GitHub's API limit; waiting 105 seconds for the reset, then trying once more (#586)");
});

test('the API limit: the rate_limit read takes the latest exhausted reset of core and graphql', () => {
  const r = run(['api', 'graphql'], [PRIMARY, {}], { reset: NOW + 10 });
  expect(r.calls[1]).toBe('api rate_limit --jq "\\([.resources.core, .resources.graphql] | map(select(.remaining == 0) | .reset) | max // 0) \\(.resources.core.limit // "")"');
});

// #790: the wrapper serves every token in the job, so it tells them apart by
// the same free read's core limit, as maxWaitMinutes() in rate-limit.ts does.
test('the job token (a limit of 1,000) waits at most max-wait-minutes, 5 by default', () => {
  expect(run(['api', 'x'], [PRIMARY, {}], { reset: NOW + 4 * 60, maxMinutes: 5 }).slept).toEqual([245]);
  const r = run(['api', 'x'], [PRIMARY], { reset: NOW + 6 * 60, maxMinutes: 5 });
  expect(r.code).toBe(1);
  expect(r.slept).toEqual([]);
  expect(r.stderr).toContain('it resets in 7 minutes, more than the 5 this job waits, so not waiting');
});

test("an App token (chesamel-bot's 5,000) keeps its hour, whatever max-wait-minutes says", () => {
  const r = run(['pr', 'merge', '804'], [PRIMARY, { out: 'merged\n' }], { reset: NOW + 40 * 60, limit: 5000, maxMinutes: 5 });
  expect(r.code).toBe(0);
  expect(r.stdout).toBe('merged\n');
  expect(r.slept).toEqual([40 * 60 + 5]);
  const far = run(['pr', 'merge', '804'], [PRIMARY], { reset: NOW + 61 * 60, limit: 5000, maxMinutes: 5 });
  expect(far.slept).toEqual([]);
  expect(far.stderr).toContain('more than the 60 this job waits');
});

test('a limit that can\'t be read counts as an App token: the hour, as maxWaitMinutes() with no header', () => {
  expect(run(['api', 'x'], [PRIMARY, {}], { reset: NOW + 30 * 60, limit: null, maxMinutes: 5 }).slept).toEqual([30 * 60 + 5]);
});

test('the API limit: a reset already past (or nothing at 0) waits only the 5-second margin', () => {
  expect(run(['api', 'x'], [PRIMARY, {}], { reset: NOW - 30 }).slept).toEqual([5]);
  expect(run(['api', 'x'], [PRIMARY, {}], { reset: 0 }).slept).toEqual([5]);
});

test('the API limit: a reset over the job\'s wait fails at once, saying why, with no JSON on stdout', () => {
  const r = run(['api', 'repos/x/y'], [PRIMARY], { reset: NOW + 61 * 60 });
  expect(r.code).toBe(1);
  expect(r.stdout).toBe('');
  expect(r.slept).toEqual([]);
  expect(r.stderr).toContain('gh: API rate limit exceeded');
  expect(r.stderr).toContain("::error::gh api repos/x/y: refused for GitHub's API limit; it resets in 62 minutes, more than the 60 this job waits, so not waiting (#586)");
});

test('the API limit: max-wait-minutes sets how long a job waits', () => {
  expect(run(['api', 'x'], [PRIMARY, {}], { reset: NOW + 9 * 60, maxMinutes: 10 }).slept).toEqual([545]);
  const r = run(['api', 'x'], [PRIMARY], { reset: NOW + 11 * 60, maxMinutes: 10 });
  expect(r.slept).toEqual([]);
  expect(r.stderr).toContain('more than the 10 this job waits');
});

test('the API limit: a reset that can\'t be read fails at once, saying why', () => {
  const r = run(['api', 'x'], [PRIMARY], { reset: 'unreadable' });
  expect(r.code).toBe(1);
  expect(r.stdout).toBe('');
  expect(r.slept).toEqual([]);
  expect(r.stderr).toContain("::error::gh api x: refused for GitHub's API limit; couldn't read when it resets, so not waiting (#586)");
});

test('a secondary limit waits 60 seconds without reading rate_limit', () => {
  const r = run(['workflow', 'run', 'policy.yml'], [SECONDARY, {}]);
  expect(r.code).toBe(0);
  expect(r.slept).toEqual([60]);
  expect(r.calls).toEqual(['workflow run policy.yml', 'workflow run policy.yml']);
  expect(r.stderr).toContain('::notice::gh workflow run: refused');
});

test('refused twice: fails, saying why, and never tries a third time', () => {
  const r = run(['api', 'x'], [PRIMARY, PRIMARY], { reset: NOW + 20 });
  expect(r.code).toBe(1);
  expect(r.stdout).toBe('');
  expect(r.calls.filter((c) => c === 'api x')).toHaveLength(2);
  expect(r.stderr).toContain("::error::gh api x: refused for GitHub's API limit; refused again after waiting, so not trying a third time (#586)");
});

test('stdin is sent again on the retry when the call reads it', () => {
  const r = run(['api', 'repos/x/y/dispatches', '--input', '-'], [SECONDARY, {}], { input: '{"event_type":"site-agents"}' });
  expect(r.code).toBe(0);
  expect(r.stdinOf(1)).toBe('{"event_type":"site-agents"}');
  expect(r.stdinOf(2)).toBe('{"event_type":"site-agents"}');
});

// The workflows: every job with a step on the job token's gh installs the
// wrapper as its first step, and its cap fits the wait.

// #1173: pinned to a commit on main; tests/site-agents-pinned-actions.spec.ts checks the SHA.
const ACTION = 'uses: JagpalSinghKooner/chesamel/.github/actions/gh-api-limit@';
const LOCAL = 'uses: ./.github/actions/gh-api-limit';
const JOB_TOKEN_GH = 'GH_TOKEN: ${{ github.token }}';

function jobs(text: string): { name: string; body: string; steps: string[] }[] {
  const body = text.slice(text.indexOf('\njobs:\n'));
  return body
    .split(/\n(?=  [A-Za-z0-9_-]+:\s*\n)/)
    .slice(1)
    .map((job) => ({ name: job.match(/^ {2}([A-Za-z0-9_-]+):/)![1], body: job, steps: job.split(/\n(?= {6}- )/).slice(1) }));
}

const found = readdirSync('.github/workflows')
  .filter((f) => f.endsWith('.yml'))
  .flatMap((file) => jobs(readFileSync(`.github/workflows/${file}`, 'utf8')).map((j) => ({ file, id: `${file}:${j.name}`, ...j })))
  .filter((j) => j.body.includes(JOB_TOKEN_GH));

test('every job running gh on the job token is found', () => {
  expect(found.map((j) => j.id).sort()).toEqual(
    [
      // #1063: CI's Preview wait is preview-wait.ts, on github.ts, so no gh.
      // #853: Consolidation's Apply counts the Consolidate job's own times.
      'coordinator-watch.yml:watch',
      'main-red.yml:main-red', // #792
      'pause.yml:policy', // #1165
      'policy.yml:relay',
      'production-check.yml:check',
      'production-hold.yml:lift',
      'production-hold.yml:policy',
      'review.yml:policy',
      'review.yml:usage-limit',
      // #806: the Role workflows' Report and Apply jobs count the work job's
      // own times, so they run no gh on the job token.
      'role-content-writer.yml:review-again', // #793
      'role-content-writer.yml:usage-limit',
      // #1161: a builder's work job reads with the job token alone.
      'role-content-writer.yml:work',
      'role-coordinator.yml:fix-round', // #950
      'role-coordinator.yml:preview',
      'role-coordinator.yml:request-done',
      'role-coordinator.yml:usage-limit',
      'role-designer.yml:usage-limit',
      'role-developer.yml:review-again', // #793
      'role-developer.yml:usage-limit',
      'role-developer.yml:work',
      'role-harness-developer.yml:review-again', // #793
      'role-harness-developer.yml:usage-limit',
      'role-harness-developer.yml:work',
      'role-seo-specialist.yml:review-again', // #793
      'role-seo-specialist.yml:usage-limit',
      'role-seo-specialist.yml:work',
    ].sort(),
  );
});

for (const job of found) {
  test(`${job.id} installs the wait first and its cap fits it (#586)`, () => {
    // CI runs the pull request's own code anyway, so it takes its checkout's
    // copy (main's would be missing until this merges); every other job main's.
    const want = job.file === 'ci.yml' ? LOCAL : ACTION;
    const at = job.steps.findIndex((s) => s.includes('/gh-api-limit'));
    expect(at, `${job.id} never installs the wait`).toBeGreaterThanOrEqual(0);
    expect(job.steps[at]).toContain(want);
    const first = job.steps.findIndex((s) => s.includes(JOB_TOKEN_GH));
    expect(at, `${job.id} installs it after its first gh step`).toBeLessThan(first);
    // Before it, only the checkout its local copy needs, or a model job's
    // Harden-Runner, which comes first of all (#1287).
    const lock = job.steps[0]?.includes('uses: step-security/harden-runner@') ? 1 : 0;
    for (const s of job.steps.slice(lock, at)) expect(s).toMatch(/uses: actions\/(checkout|setup-node)@/);
    if (job.file !== 'ci.yml') expect(at).toBe(lock);
    // The job token's wait is max-wait-minutes (5 by default); a job that also
    // mints an App token can wait that token's hour (#790).
    const jobMax = Number(job.steps[at].match(/max-wait-minutes: '?(\d+)'?/)?.[1] ?? 5);
    const max = job.body.includes('create-github-app-token') ? Math.max(jobMax, 60) : jobMax;
    const timeout = Number(job.body.match(/^ {4}timeout-minutes: (\d+)/m)?.[1]);
    expect(timeout, `${job.id}: timeout-minutes must leave 10 minutes beyond a ${max}-minute wait`).toBeGreaterThanOrEqual(max + 10);
  });
}

test("CI's Preview wait runs no gh: github.ts on the job token, which waits at most 5 minutes for a reset, inside its 50-minute cap (#790, #1063)", () => {
  const ci = jobs(readFileSync('.github/workflows/ci.yml', 'utf8')).find((j) => j.name === 'preview-parity')!;
  expect(ci.body).toMatch(/^ {4}timeout-minutes: 50$/m);
  expect(ci.body).not.toContain(JOB_TOKEN_GH);
  const wait = ci.steps.find((s) => s.includes('name: Wait for the Cloudflare Preview'))!;
  expect(wait).toContain('GITHUB_TOKEN: ${{ github.token }}');
  expect(wait).toContain('run: node .github/agents/preview-wait.ts');
  expect(readFileSync('.github/agents/preview-wait.ts', 'utf8')).toContain("from './github.ts'");
});

test('no time-cap read goes through gh, so none can write GitHub\'s error into $GITHUB_OUTPUT (#586, PR #580)', () => {
  // #790: the verdict's read went; it now counts from the review job's own times.
  // #806: so did the six Role workflows'; #853: and Consolidation's, the last.
  for (const file of readdirSync('.github/workflows').filter((f) => f.endsWith('.yml'))) {
    const text = readFileSync(`.github/workflows/${file}`, 'utf8');
    expect(text, file).not.toContain('minutes=$(gh api');
    expect(text, file).not.toContain('|| echo 0)');
  }
});

test('the action installs the wrapper as gh, keeping the first real gh', () => {
  const action = readFileSync('.github/actions/gh-api-limit/action.yml', 'utf8');
  expect(action).toContain('install -m 755 "$GITHUB_ACTION_PATH/gh.sh" "$bin/gh"');
  expect(action).toContain('real="${GH_API_LIMIT_REAL:-$(command -v gh)}"');
  expect(action).toContain('echo "$bin" >> "$GITHUB_PATH"');
  // #790: fail fast, never sleep until the hour.
  expect(action).toMatch(/max-wait-minutes:\n[\s\S]*default: '5'/);
});
