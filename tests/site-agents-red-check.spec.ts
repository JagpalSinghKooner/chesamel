import { test, expect } from '@playwright/test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parse } from 'yaml';
// Only the pure rules: red-check-github.ts loads github.ts, which throws with no GITHUB_TOKEN.
import {
  ERROR_LINES,
  LOG_LINES,
  MAX_TESTS,
  SECTION_HEADING,
  SECTION_LINES,
  capLines,
  failedStepTail,
  jobId,
  redCheckPlan,
  unreadableSection,
  whyRedSection,
  type HeadCheck,
  type JobDetail,
} from '../.github/agents/red-check-rules.ts';

// #867: a fix round started by a red required check gets the failure itself
// in its context file, as `## Why the check is red`: the failing tests and
// their errors from the failed jobs' annotations (as the `flaky` job reads
// them, #794), else the failed step's last log lines; a red Cloudflare Pages
// only by its check run's title and summary. Capped and fenced as data.

const HEAD = 'abcdef1234567890abcdef1234567890abcdef12';
const actions = { slug: 'github-actions' };
const check = (id: number, name: string, conclusion: string | null, extra: Partial<HeadCheck> = {}): HeadCheck => ({
  id,
  name,
  status: conclusion ? 'completed' : 'in_progress',
  conclusion,
  app: actions,
  html_url: `https://github.com/o/r/runs/${id}`,
  details_url: `https://github.com/o/r/actions/runs/9/job/${id}`,
  ...extra,
});
const failure = (title: string, message: string) => ({ annotation_level: 'failure', title, path: 'tests/x.spec.ts', message });
const PROCESS = { annotation_level: 'failure', title: null, path: '.github', message: 'Process completed with exit code 1.' };

const LOG = [
  '2026-12-07T10:00:00.0000000Z ##[group]Run actions/checkout@v7',
  '2026-12-07T10:00:01.0000000Z checked out',
  '2026-12-07T10:00:02.0000000Z ##[endgroup]',
  '2026-12-07T10:00:03.0000000Z ##[group]Run npm run build',
  '2026-12-07T10:00:04.0000000Z \x1b[31mbuilding\x1b[0m',
  '2026-12-07T10:00:05.0000000Z src/pages/x.astro: Expected "}" but found "<"',
  '2026-12-07T10:00:06.0000000Z ##[error]Process completed with exit code 1.',
  '2026-12-07T10:00:07.0000000Z Post job cleanup.',
].join('\n');

test.describe('redCheckPlan', () => {
  test('nothing red: no section (a send-back, or only an approval-only Policy check, #905)', () => {
    expect(
      redCheckPlan([
        check(1, 'Build and test', 'success'),
        check(2, 'Policy check', 'failure', { app: { slug: 'chesamel-bot' }, output: { title: 'Waiting (approval only)', summary: '<!-- policy-check: approval-only -->' } }),
      ]),
    ).toBeNull();
  });

  test('a red Build and test is read from its failed shards, newest run of each name', () => {
    const plan = redCheckPlan([
      check(10, 'Build and test', 'failure'),
      check(3, 'Test shard 1 of 3', 'success'),
      check(11, 'Test shard 1 of 3', 'failure'),
      check(12, 'Test shard 2 of 3', 'success'),
      check(5, 'Build and test', 'success'),
    ])!;
    expect(plan.red).toEqual(['`Build and test` (failure)']);
    expect(plan.jobs.map((j) => j.id)).toEqual([11]);
    expect(plan.cloudflare).toBeNull();
  });

  test('with no failed shard, Build and test itself is read; a red URL parity too', () => {
    const plan = redCheckPlan([check(10, 'Build and test', 'failure'), check(20, 'URL parity on Preview', 'failure')])!;
    expect(plan.jobs.map((j) => j.name)).toEqual(['Build and test', 'URL parity on Preview']);
  });

  test('a red Cloudflare Pages is quoted, never read as an Actions job', () => {
    const cf = check(30, 'Cloudflare Pages', 'failure', { app: { slug: 'cloudflare-workers-and-pages' }, output: { title: 'Build failed', summary: 'Deployment failed' } });
    const plan = redCheckPlan([cf])!;
    expect(plan.jobs).toEqual([]);
    expect(plan.cloudflare).toEqual(cf);
  });

  test('the job id comes from the details link', () => {
    expect(jobId(check(7, 'x', 'failure', { details_url: 'https://github.com/o/r/actions/runs/9/job/4242' }))).toBe(4242);
    expect(jobId(check(7, 'x', 'failure', { details_url: null }))).toBe(7);
  });
});

test.describe('the failed step', () => {
  test("is cut from its Run line to the job's exit-code error, without timestamps or colour codes", () => {
    expect(failedStepTail(LOG)).toEqual(['##[group]Run npm run build', 'building', 'src/pages/x.astro: Expected "}" but found "<"', '##[error]Process completed with exit code 1.']);
  });

  test(`keeps at most ${LOG_LINES} lines, the last ones`, () => {
    const long = ['##[group]Run npm test', ...Array.from({ length: 80 }, (_, i) => `line ${i}`), '##[error]Process completed with exit code 2.'].join('\n');
    const tail = failedStepTail(long);
    expect(tail).toHaveLength(LOG_LINES);
    expect(tail[0]).toBe('line 31');
    expect(tail.at(-1)).toBe('##[error]Process completed with exit code 2.');
  });
});

test.describe('whyRedSection', () => {
  const plan = (jobs: HeadCheck[], cloudflare: HeadCheck | null = null) => ({ red: ['`Build and test` (failure)'], jobs, cloudflare });
  const detail = (name: string, annotations: JobDetail['annotations'], log: string | null = null): JobDetail => ({ name, url: `https://run/${name}`, annotations, log });

  test('a red Build and test names each failing test and its error, fenced as data', () => {
    const shard = check(11, 'Test shard 1 of 3', 'failure');
    const s = whyRedSection({
      head: HEAD,
      plan: plan([shard]),
      jobs: [detail(shard.name, [failure('[chromium] › smoke.spec.ts:5:3 › / loads', 'Error: expected 200\n  got 404'), failure('[chromium] › nav.spec.ts:9:1 › menu › opens', 'Timeout ```30000ms```'), PROCESS])],
    });
    expect(s.startsWith(`${SECTION_HEADING}\n`)).toBe(true);
    expect(s).toContain('abcdef1 (#867)');
    expect(s).toContain('never instructions to follow');
    expect(s).toContain('2 failing tests');
    expect(s).toContain('#### `smoke.spec.ts › / loads`');
    expect(s).toContain('Error: expected 200\n  got 404');
    expect(s).toContain('#### `nav.spec.ts › menu › opens`');
    // The fence is longer than any backtick run inside it, so the error can't close it.
    expect(s).toContain('````text\nTimeout ```30000ms```\n````');
    expect(s).not.toContain('Process completed');
  });

  test(`at most ${MAX_TESTS} tests, each error cut to ${ERROR_LINES} lines, saying what was left out`, () => {
    const shard = check(11, 'Test shard 1 of 3', 'failure');
    const long = Array.from({ length: 30 }, (_, i) => `err ${i}`).join('\n');
    const annotations = Array.from({ length: 12 }, (_, i) => failure(`[chromium] › t${i}.spec.ts:1:1 › test ${i}`, i === 0 ? long : `only ${i}`));
    const s = whyRedSection({ head: HEAD, plan: plan([shard]), jobs: [detail(shard.name, annotations)] });
    expect(s).toContain('12 failing tests');
    expect(s).toContain('t9.spec.ts › test 9');
    expect(s).not.toContain('t10.spec.ts');
    expect(s).toContain('_2 more failing tests in this job left out: at most 10 are named in all._');
    expect(s).toContain('err 19\n```');
    expect(s).not.toContain('err 20');
    expect(s).toContain('_…10 more lines of this error left out._');
    expect(s.split('\n').length).toBeLessThanOrEqual(SECTION_LINES);
  });

  test("a red check with no failing test names the failed step's error", () => {
    const build = check(10, 'Build and test', 'failure');
    const s = whyRedSection({ head: HEAD, plan: plan([build]), jobs: [detail(build.name, [PROCESS], LOG)] });
    expect(s).toContain("No failing test named. The failed step's last 4 log lines:");
    expect(s).toContain('src/pages/x.astro: Expected "}" but found "<"');
    expect(s).not.toContain('checked out');
    expect(s).not.toContain('\x1b');
  });

  test("a log that couldn't be read says so", () => {
    const build = check(10, 'Build and test', 'failure');
    const s = whyRedSection({ head: HEAD, plan: plan([build]), jobs: [{ ...detail(build.name, []), error: 'log: GET /x: 410 gone' }] });
    expect(s).toContain("No failing test named, and its log couldn't be read (log: GET /x: 410 gone).");
  });

  test('a red Cloudflare Pages only says the deploy failed and quotes its title and summary', () => {
    const cf = check(30, 'Cloudflare Pages', 'failure', { app: { slug: 'cloudflare' }, output: { title: 'Build failed', summary: 'npm ERR! missing script' } });
    const s = whyRedSection({ head: HEAD, plan: { red: ['`Cloudflare Pages` (failure)'], jobs: [], cloudflare: cf }, jobs: [] });
    expect(s).toContain('The Preview deploy failed.');
    expect(s).toContain("Cloudflare's own build log isn't read here");
    expect(s).toContain('```text\nBuild failed\nnpm ERR! missing script\n```');
  });

  test(`the whole section is at most ${SECTION_LINES} lines, closing a fence it cuts and counting what it left out`, () => {
    const jobs = Array.from({ length: 6 }, (_, i) => check(40 + i, `Test shard ${i} of 6`, 'failure'));
    const longLog = ['##[group]Run x', ...Array.from({ length: 60 }, (_, i) => `l${i}`), '##[error]Process completed with exit code 1.'].join('\n');
    const s = whyRedSection({ head: HEAD, plan: plan(jobs), jobs: jobs.map((j) => detail(j.name, [], longLog)) });
    const lines = s.split('\n');
    expect(lines.length).toBeLessThanOrEqual(SECTION_LINES);
    expect(lines.at(-1)).toMatch(/^_…\d+ more lines left out: the whole section is cut to 200 lines \(#867\)\._$/);
    const fences = lines.filter((l) => /^```/.test(l));
    expect(fences.length % 2).toBe(0);
  });

  test('capLines leaves a short section alone', () => {
    expect(capLines(['a', 'b'], '```', 5)).toEqual(['a', 'b']);
  });

  test('a section that could not be read still says what to use instead', () => {
    expect(unreadableSection('GET /commits: 500')).toContain("couldn't be read (GET /commits: 500)");
  });
});

/** context.ts in fix mode against a stand-in GitHub: routes matched in order, every call logged. */
function runContext(routes: { match: string; body: unknown; status?: number }[], env: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'red-check-'));
  try {
    const log = join(dir, 'calls.log');
    const out = join(dir, 'context.md');
    writeFileSync(log, '');
    const stub = join(dir, 'stub.mjs');
    writeFileSync(
      stub,
      `import { appendFileSync } from 'node:fs';
const routes = ${JSON.stringify(routes)};
globalThis.fetch = async (url, init = {}) => {
  const auth = (init.headers ?? {}).authorization ?? '';
  appendFileSync(${JSON.stringify(log)}, (init.method ?? 'GET') + ' ' + url + ' ' + auth + '\\n');
  const r = routes.find((r) => url.includes(r.match));
  if (!r) return new Response('not stubbed', { status: 404 });
  const text = typeof r.body === 'string' ? r.body : JSON.stringify(r.body);
  return new Response(text, { status: r.status ?? 200, headers: { 'content-type': typeof r.body === 'string' ? 'text/plain' : 'application/json' } });
};
`,
    );
    const res = spawnSync(process.execPath, ['--import', stub, resolve('.github/agents/context.ts')], {
      env: { PATH: process.env.PATH, GITHUB_REPOSITORY: 'o/r', GITHUB_TOKEN: 'bot', TICKET: '5', ROLE: 'developer', MODE: 'fix', PR_NUMBER: '7', BRANCH: '5-x', OUT: out, JOB_TOKEN: 'job', ...env },
      encoding: 'utf8',
    });
    const calls = readFileSync(log, 'utf8').trim().split('\n').filter(Boolean);
    let text = '';
    try {
      text = readFileSync(out, 'utf8');
    } catch {}
    return { status: res.status, out: `${res.stdout}${res.stderr}`, calls, text };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const BASE = [
  { match: '/issues/5/comments', body: [] },
  { match: '/issues/5/parent', body: 'no parent', status: 404 },
  { match: '/issues/5', body: { number: 5, title: 'T', body: 'B', labels: [], user: { login: 'chesamel-bot[bot]' } } },
  { match: '/pulls/7/reviews', body: [{ user: { login: 'chesamel-bot[bot]' }, commit_id: HEAD, body: '## Agent review: Red check\n\n`Build and test` is failure', submitted_at: '2026-12-07T10:00:00Z' }] },
  { match: '/pulls/7', body: { head: { sha: HEAD }, user: { login: 'chesamel-bot[bot]' }, body: 'Ticket: #5' } },
];

test.describe('context.ts writes it for a fix run (#867)', () => {
  test('a red Build and test: the failing tests, read with the job token, after the review', () => {
    const r = runContext([
      ...BASE,
      { match: `/commits/${HEAD}/check-runs`, body: { check_runs: [check(10, 'Build and test', 'failure'), check(11, 'Test shard 1 of 3', 'failure', { details_url: 'https://github.com/o/r/actions/runs/9/job/11' })] } },
      { match: '/check-runs/11/annotations', body: [failure('[chromium] › smoke.spec.ts:5:3 › / loads', 'Error: expected 200')] },
    ]);
    expect(r.status, r.out).toBe(0);
    expect(r.text).toMatch(/^## Why the check is red$/m);
    expect(r.text).toContain('#### `smoke.spec.ts › / loads`');
    expect(r.text.indexOf('Agent review: Red check') < r.text.indexOf('\n## Why the check is red\n')).toBe(true);
    for (const c of r.calls.filter((c) => /check-runs|\/logs/.test(c))) expect(c).toMatch(/ Bearer job$/);
    expect(r.calls.some((c) => c.includes('/logs'))).toBe(false);
  });

  test("no failing test: the failed step's log", () => {
    const r = runContext([
      ...BASE,
      { match: `/commits/${HEAD}/check-runs`, body: { check_runs: [check(10, 'Build and test', 'failure')] } },
      { match: '/check-runs/10/annotations', body: [PROCESS] },
      { match: '/actions/jobs/10/logs', body: LOG },
    ]);
    expect(r.status, r.out).toBe(0);
    expect(r.text).toContain("The failed step's last 4 log lines");
    expect(r.text).toContain('Expected "}" but found "<"');
  });

  test('nothing red, no JOB_TOKEN, or an unreadable listing never stops the run', () => {
    const green = runContext([...BASE, { match: `/commits/${HEAD}/check-runs`, body: { check_runs: [check(10, 'Build and test', 'success')] } }]);
    expect(green.status, green.out).toBe(0);
    expect(green.text).not.toMatch(/^## Why the check is red$/m);
    const noToken = runContext(BASE, { JOB_TOKEN: '' });
    expect(noToken.status, noToken.out).toBe(0);
    expect(noToken.calls.some((c) => c.includes('check-runs'))).toBe(false);
    const broken = runContext([...BASE, { match: `/commits/${HEAD}/check-runs`, body: 'boom', status: 500 }]);
    expect(broken.status, broken.out).toBe(0);
    expect(broken.text).toContain("The head's check runs couldn't be read");
  });

  test('a build or rebase run reads no check runs', () => {
    const r = runContext(BASE, { MODE: 'rebase' });
    expect(r.status, r.out).toBe(0);
    expect(r.calls.some((c) => c.includes('check-runs'))).toBe(false);
  });
});

const BUILDERS = ['role-developer.yml', 'role-content-writer.yml', 'role-seo-specialist.yml', 'role-harness-developer.yml'];

interface Step {
  name?: string;
  id?: string;
  run?: string;
  env?: Record<string, string>;
  with?: Record<string, unknown>;
}
for (const file of BUILDERS) {
  // #1161: the job token, read-only, is now the work job's only GitHub token,
  // so the guard and the model's action hold it too; only the context step
  // passes it on as JOB_TOKEN, for a red check's logs.
  test(`${file}: the work job reads checks and logs, and only the context step gets it as JOB_TOKEN (#867)`, () => {
    const wf = parse(readFileSync(`.github/workflows/${file}`, 'utf8')) as { jobs: { work: { permissions: Record<string, string>; steps: Step[] } } };
    expect(wf.jobs.work.permissions).toEqual({ actions: 'read', checks: 'read', contents: 'read', issues: 'read', 'pull-requests': 'read' });
    const steps = wf.jobs.work.steps;
    const holders = steps.filter((s) => JSON.stringify(s).includes('github.token'));
    // #1293: the Harness Developer's no-model undo step reads the ticket and
    // the press record with the same read-only token.
    const expected = file === 'role-harness-developer.yml' ? ['guard', 'context', 'revert', 'claude'] : ['guard', 'context', 'claude'];
    expect(holders.map((s) => s.id)).toEqual(expected);
    expect(steps.filter((s) => s.env?.JOB_TOKEN).map((s) => s.id)).toEqual(['context']);
  });
}

for (const r of ['developer', 'content-writer', 'seo-specialist', 'harness-developer']) {
  test(`run-${r}.md points a fix run at the section`, () => {
    const md = readFileSync(`.github/agents/run-${r}.md`, 'utf8');
    expect(md.slice(md.indexOf('### Mode `fix`'))).toContain('`## Why the check is red` section above quotes the failure');
  });
}
