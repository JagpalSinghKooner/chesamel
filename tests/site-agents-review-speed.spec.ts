import { test, expect } from '@playwright/test';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { parse } from 'yaml';
import { JOB_TOKEN_LIMIT, JOB_TOKEN_MAX_WAIT_MINUTES, MAX_LIMIT_WAIT_MINUTES, fetchWithLimit, limitWaitMs, maxWaitMinutes, type LimitDeps } from '../.github/agents/rate-limit.ts';
import { changedFilesFromNameStatus } from '../.github/agents/docs-only.ts';

// #790: review speed. Nothing sleeps on the Actions job token's 1,000 calls an
// hour: one Policy run per verdict, the verdict's time cap and CI's "Docs
// only?" spend no job-token call, and a job that still hits the job token's
// limit fails within a few minutes instead of sleeping until the hour.

type Step = { id?: string; name?: string; uses?: string; run?: string; if?: string; with?: Record<string, unknown>; env?: Record<string, string> };
type Job = { if?: string; needs?: string | string[]; outputs?: Record<string, string>; steps: Step[] };
const workflow = (file: string) => parse(readFileSync(`.github/workflows/${file}`, 'utf8')) as { jobs: Record<string, Job> };

test.describe('one Policy run per verdict', () => {
  const relay = workflow('policy.yml').jobs.relay;

  test("policy.yml's relay ignores reviews by chesamel-bot, so a verdict's own review starts no second run", () => {
    expect(relay.if).toBe("github.event_name == 'pull_request_review' && github.event.review.user.login != 'chesamel-bot[bot]'");
  });

  test("the relay still relays every other review, the Project Manager's approval included", () => {
    // Nothing else in the condition narrows it: only chesamel-bot's own reviews are left out.
    expect(relay.if).not.toContain('JagpalSinghKooner');
    expect(relay.if!.match(/!=/g)).toHaveLength(1);
  });

  test("review.yml's verdict still starts the Policy check once, after every verdict", () => {
    const jobs = workflow('review.yml').jobs;
    const starts = Object.entries(jobs).filter(([, j]) => j.steps.some((s) => s.run?.includes('gh workflow run policy.yml')));
    expect(starts.map(([name]) => name)).toEqual(['policy']);
    expect(jobs.policy.needs).toEqual(['gate', 'verdict']);
    expect(jobs.policy.if).toBe("always() && needs.verdict.result == 'success' && needs.gate.outputs.pr != ''");
  });
});

test.describe("the verdict's time cap reads no API", () => {
  const jobs = workflow('review.yml').jobs;
  const time = jobs.verdict.steps.find((s) => s.id === 'time')!;

  test('the review job records when it started and ended; the gate when it finished', () => {
    // #1287: after Harden-Runner, first in every model job.
    expect(jobs.review.steps[0].uses).toMatch(/^step-security\/harden-runner@/);
    expect(jobs.review.steps[1]).toMatchObject({ id: 'started', run: 'echo "at=$(date +%s)" >> "$GITHUB_OUTPUT"' });
    // Just before the API budget's closing step (#433), which stays last.
    const last = jobs.review.steps.at(-2)!;
    expect(last).toMatchObject({ id: 'ended', if: 'always()', run: 'echo "at=$(date +%s)" >> "$GITHUB_OUTPUT"' });
    expect(jobs.review.outputs).toMatchObject({ started: '${{ steps.started.outputs.at }}', ended: '${{ steps.ended.outputs.at }}' });
    expect(jobs.gate.steps.at(-1)).toMatchObject({ id: 'clock', run: 'echo "at=$(date +%s)" >> "$GITHUB_OUTPUT"' });
    expect(jobs.gate.outputs).toMatchObject({ finished: '${{ steps.clock.outputs.at }}' });
  });

  test('"How long the review ran" uses no token and no gh, and the verdict job no gh wrapper', () => {
    expect(time.name).toBe('How long the review ran');
    expect(JSON.stringify(time)).not.toMatch(/github\.token|GH_TOKEN|gh api/);
    expect(time.env).toEqual({ STARTED: '${{ needs.review.outputs.started || needs.gate.outputs.finished }}', ENDED: '${{ needs.review.outputs.ended }}' });
    expect(JSON.stringify(jobs.verdict.steps)).not.toContain('gh-api-limit');
    expect(jobs.verdict.steps.find((s) => s.id === 'closeout')?.env?.MINUTES).toBe('${{ steps.time.outputs.minutes }}');
  });

  function minutes(env: Record<string, string>): string {
    const dir = mkdtempSync(join(tmpdir(), 'review-minutes-'));
    try {
      const out = join(dir, 'output');
      writeFileSync(out, '');
      const r = spawnSync('bash', ['-e', '-c', time.run!], { encoding: 'utf8', env: { PATH: process.env.PATH, GITHUB_OUTPUT: out, ...env } });
      expect(r.status, r.stderr).toBe(0);
      return readFileSync(out, 'utf8');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  test('minutes from start to end, rounded down', () => {
    expect(minutes({ STARTED: '1000', ENDED: String(1000 + 12 * 60 + 59) })).toBe('minutes=12\n');
  });

  test('a review stopped by its time cap has no end: it ran until now', () => {
    const now = Math.floor(Date.now() / 1000);
    expect(minutes({ STARTED: String(now - 30 * 60 - 5), ENDED: '' })).toBe('minutes=30\n');
  });

  test('no start (or nonsense) is 0, as a failed read was', () => {
    expect(minutes({ STARTED: '', ENDED: '2000' })).toBe('minutes=0\n');
    expect(minutes({ STARTED: 'x', ENDED: '2000' })).toBe('minutes=0\n');
    expect(minutes({ STARTED: '3000', ENDED: '2000' })).toBe('minutes=0\n');
  });
});

test.describe('"Docs only?" reads the merge commit, not the API', () => {
  test('parses git diff --name-status -z, renames by both paths', () => {
    const z = ['M', 'docs/a.md', 'R087', 'docs/old.md', 'docs/new.md', 'A', 'src/pages/x.astro', 'D', 'GLOSSARY.md', 'T', 'link.md', ''].join('\0');
    expect(changedFilesFromNameStatus(z)).toEqual([
      { filename: 'docs/a.md' },
      { previous_filename: 'docs/old.md', filename: 'docs/new.md' },
      { filename: 'src/pages/x.astro' },
      { filename: 'GLOSSARY.md' },
      { filename: 'link.md' },
    ]);
    expect(changedFilesFromNameStatus('')).toEqual([]);
  });

  test("ci.yml's two jobs fetch the merge commit's parents and pass the head", () => {
    const jobs = workflow('ci.yml').jobs;
    for (const name of ['shard', 'preview-parity']) {
      const first = jobs[name].steps.find((s) => s.uses?.startsWith('actions/checkout') && !s.with?.ref)!;
      expect(first.with?.['fetch-depth'], name).toBe(2);
      const docs = jobs[name].steps.find((s) => s.id === 'docs')!;
      expect(docs.env?.HEAD_SHA, name).toBe('${{ github.event.pull_request.head.sha }}');
    }
  });

  /** A pull request's merge commit: main gets `base`, the branch `change`, HEAD is their merge. */
  function mergeRepo(change: Record<string, string | null>, renames: [string, string][] = []) {
    const dir = mkdtempSync(join(tmpdir(), 'docs-only-git-'));
    const git = (...a: string[]) => execFileSync('git', a, { cwd: dir, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } }).trim();
    const put = (path: string, body: string) => {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), body);
    };
    git('init', '-q', '-b', 'main');
    put('README.md', 'hello\n');
    put('docs/old.md', 'a long enough body to be seen as the same file\n'.repeat(5));
    put('src/pages/index.astro', '<h1>x</h1>\n');
    git('add', '-A');
    git('commit', '-q', '-m', 'base');
    git('checkout', '-q', '-b', 'pr');
    for (const [from, to] of renames) {
      mkdirSync(dirname(join(dir, to)), { recursive: true });
      git('mv', from, to);
    }
    for (const [path, body] of Object.entries(change)) {
      if (body === null) git('rm', '-q', path);
      else put(path, body);
    }
    git('add', '-A');
    git('commit', '-q', '-m', 'change');
    const head = git('rev-parse', 'HEAD');
    git('checkout', '-q', 'main');
    put('other.txt', 'main moved on\n');
    git('add', '-A');
    git('commit', '-q', '-m', 'main moved');
    git('merge', '-q', '--no-ff', '-m', 'merge', 'pr');
    return { dir, head };
  }

  /** Runs main's docs-only-check.ts in the checkout, with no token: any API call would fail closed. */
  function check(dir: string, env: Record<string, string>) {
    const out = join(dir, '.output');
    writeFileSync(out, '');
    const r = spawnSync(process.execPath, [resolve('.github/agents/docs-only-check.ts')], {
      cwd: dir,
      encoding: 'utf8',
      env: { PATH: process.env.PATH, GITHUB_OUTPUT: out, GITHUB_REPOSITORY: 'owner/repo', PR_NUMBER: '5', GITHUB_API_URL: 'http://127.0.0.1:9', ...env },
    });
    return { output: readFileSync(out, 'utf8'), log: `${r.stdout}${r.stderr}` };
  }

  test('a docs-only change is seen from git alone', () => {
    const { dir, head } = mergeRepo({ 'README.md': 'changed\n', 'docs/new.md': 'new\n' });
    try {
      const r = check(dir, { HEAD_SHA: head, CHANGED_FILES: '2' });
      expect(r.output, r.log).toBe('only=true\n');
      expect(r.log).toContain('from the merge commit');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('a rename out of src/ or a code change is never docs only', () => {
    const a = mergeRepo({ 'src/pages/index.astro': '<h1>y</h1>\n' });
    const b = mergeRepo({}, [['docs/old.md', 'src/content/pages/old.md']]);
    try {
      expect(check(a.dir, { HEAD_SHA: a.head, CHANGED_FILES: '1' }).output).toBe('only=false\n');
      const r = check(b.dir, { HEAD_SHA: b.head, CHANGED_FILES: '1' });
      expect(r.output, r.log).toBe('only=false\n');
      expect(r.log).toContain('docs/old.md -> src/content/pages/old.md');
    } finally {
      rmSync(a.dir, { recursive: true, force: true });
      rmSync(b.dir, { recursive: true, force: true });
    }
  });

  test("main's changes since the branch never count as the pull request's", () => {
    const { dir, head } = mergeRepo({ 'docs/x.md': 'x\n' });
    try {
      expect(check(dir, { HEAD_SHA: head, CHANGED_FILES: '1' }).output).toBe('only=true\n');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("a count that doesn't match the pull request's, or a HEAD that isn't its merge, fails closed", () => {
    const { dir, head } = mergeRepo({ 'docs/x.md': 'x\n' });
    try {
      expect(check(dir, { HEAD_SHA: head, CHANGED_FILES: '2' }).output).toBe('only=false\n');
      // Not the merge of this head: falls back to the API, which (no server here) fails closed.
      const r = check(dir, { HEAD_SHA: 'f'.repeat(40), CHANGED_FILES: '1' });
      expect(r.output).toBe('only=false\n');
      expect(r.log).not.toContain('from the merge commit');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

test.describe('fail fast on the job token', () => {
  const NOW = Date.parse('2026-12-07T10:00:00Z');
  const sec = (ms: number) => String(Math.floor(ms / 1000));
  const h = (o: Record<string, string>) => new Headers(o);

  test('the job token (an hourly limit of 1,000) waits at most 5 minutes; an App keeps its hour', () => {
    expect(JOB_TOKEN_LIMIT).toBe(1000);
    expect(JOB_TOKEN_MAX_WAIT_MINUTES).toBe(5);
    expect(MAX_LIMIT_WAIT_MINUTES).toBe(60);
    expect(maxWaitMinutes(h({ 'x-ratelimit-limit': '1000' }))).toBe(5);
    expect(maxWaitMinutes(h({ 'x-ratelimit-limit': '5000' }))).toBe(60);
    expect(maxWaitMinutes(h({}))).toBe(60);
    const job = (reset: number) => h({ 'x-ratelimit-limit': '1000', 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': sec(reset) });
    expect(limitWaitMs(job(NOW + 4 * 60_000), NOW)).toBe(4 * 60_000 + 5_000);
    expect(limitWaitMs(job(NOW + 6 * 60_000), NOW)).toBeNull();
    expect(limitWaitMs(h({ 'x-ratelimit-limit': '5000', 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': sec(NOW + 40 * 60_000) }), NOW)).toBe(40 * 60_000 + 5_000);
  });

  test('a job-token call whose reset is 20 minutes away fails at once, saying why', async () => {
    const calls: string[] = [];
    const slept: number[] = [];
    const logs: string[] = [];
    const deps: LimitDeps = {
      fetch: (async (url: string) => {
        calls.push(url);
        return new Response('{"message":"API rate limit exceeded for installation"}', { status: 403, headers: { 'x-ratelimit-limit': '1000', 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': sec(NOW + 20 * 60_000) } });
      }) as typeof fetch,
      sleep: async (ms) => void slept.push(ms),
      now: () => NOW,
      log: (l) => void logs.push(l),
    };
    expect((await fetchWithLimit('https://api.github.com/x', {}, deps)).status).toBe(403);
    expect(calls).toHaveLength(1);
    expect(slept).toEqual([]);
    expect(logs.join('\n')).toContain('over 5 minutes away');
  });

  test("gh-api-limit waits at most 5 minutes by default on the job token, an App token its hour, and CI's URL parity no longer", () => {
    expect(readFileSync('.github/actions/gh-api-limit/action.yml', 'utf8')).toMatch(/max-wait-minutes:\n[\s\S]*default: '5'/);
    const sh = readFileSync('.github/actions/gh-api-limit/gh.sh', 'utf8');
    expect(sh).toContain('job_max_minutes="${GH_API_LIMIT_MAX_MINUTES:-5}"');
    expect(sh).toContain(`APP_MAX_MINUTES=${MAX_LIMIT_WAIT_MINUTES}`);
    expect(sh).toContain(`JOB_TOKEN_LIMIT=${JOB_TOKEN_LIMIT}`);
    // #1063: CI's URL parity runs no gh any more; its Preview wait is github.ts on the job token (5 minutes at most).
    expect(workflow('ci.yml').jobs['preview-parity'].steps.find((s) => s.uses === './.github/actions/gh-api-limit')).toBeUndefined();
  });

  test('no workflow sets a gh-api-limit wait over 5 minutes', () => {
    for (const file of readdirSync('.github/workflows').filter((f) => f.endsWith('.yml'))) {
      for (const m of readFileSync(`.github/workflows/${file}`, 'utf8').matchAll(/max-wait-minutes: '?(\d+)'?/g)) {
        expect(Number(m[1]), file).toBeLessThanOrEqual(5);
      }
    }
  });
});
