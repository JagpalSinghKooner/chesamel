import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  CHECK_JOB,
  PAGES_STEP,
  jobsPath,
  productionHold,
  readCheckedHoldInput,
  readHold,
  type CheckRun,
  type Job,
  type RedIssue,
} from '../.github/policy/hold.ts';
import { lastPosted, samePosted, waitsOnReview } from '../.github/policy/reuse.ts';
import { evaluate, type PolicyInput } from '../.github/policy/policy.ts';

// #676 (from #490, part of #432): the `Policy check` made 89 to 92 GitHub
// calls a run. Nearly all were the production hold's lift candidates: once a
// `production-red` issue has closed, every passing push run of the production
// check since the close is a candidate, and each one's jobs were read
// (one call a run, up to 100). Settled: read less, same behaviour. The hold
// now stops at the first candidate that loaded its pages, the head's checks
// are read only when a green `Agent review` could change the verdict, and a
// result the same as the one already on the head isn't posted again.

// ---------------------------------------------------------------------------
// A stand-in GitHub for run.ts, logging every call.

interface Route {
  match: string;
  method?: string;
  status?: number;
  body?: unknown;
}
interface Call {
  method: string;
  path: string;
  body: Record<string, unknown> | null;
}

function runPolicy(env: Record<string, string>, routes: Route[]) {
  const dir = mkdtempSync(join(tmpdir(), 'policy-calls-'));
  try {
    const log = join(dir, 'calls.log');
    const summary = join(dir, 'summary.md');
    writeFileSync(log, '');
    writeFileSync(summary, '');
    const stub = join(dir, 'stub.mjs');
    writeFileSync(
      stub,
      `import { appendFileSync } from 'node:fs';
const routes = ${JSON.stringify(routes)};
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url);
  const method = init.method ?? 'GET';
  const path = url.pathname.replace('/repos/owner/repo', '');
  appendFileSync(${JSON.stringify(log)}, JSON.stringify({ method, path: path + url.search, body: init.body ? JSON.parse(init.body) : null }) + '\\n');
  const r = routes.find((r) => (r.method ?? 'GET') === method && (path + url.search).startsWith(r.match)) ?? { body: method === 'GET' ? [] : {} };
  const status = r.status ?? 200;
  const text = typeof r.body === 'string' ? r.body : JSON.stringify(r.body ?? {});
  const type = typeof r.body === 'string' && status === 200 ? 'application/vnd.github.raw+json' : 'application/json';
  return new Response(status === 204 ? null : text, { status, headers: { 'content-type': type } });
};
`,
    );
    const res = spawnSync(process.execPath, ['--import', pathToFileURL(stub).href, resolve('.github/policy/run.ts')], {
      env: { PATH: process.env.PATH ?? '', GITHUB_REPOSITORY: 'owner/repo', GITHUB_TOKEN: 'x', CHECK_TOKEN: 'app', GITHUB_RUN_ID: '99', GITHUB_STEP_SUMMARY: summary, ...env },
      encoding: 'utf8',
    });
    const calls: Call[] = readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
    return { status: res.status, out: `${res.stdout}${res.stderr}`, calls, summary: readFileSync(summary, 'utf8') };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const scopes = readFileSync('site-agents/scopes.json', 'utf8');
const CLOSED = '2026-12-05T10:00:00Z';
const RED_ISSUES = [{ number: 300, state: 'closed', created_at: '2026-12-05T09:00:00Z', closed_at: CLOSED }];
const PASSED: Job[] = [{ name: CHECK_JOB, conclusion: 'success', steps: [{ name: PAGES_STEP, conclusion: 'success' }] }];
const SUPERSEDED: Job[] = [{ name: CHECK_JOB, conclusion: 'success', steps: [{ name: PAGES_STEP, conclusion: 'skipped' }] }];

/** `n` passing push runs of the production check after the red issue closed, one per merge, oldest first; main's head is the newest. */
function pushRuns(n: number): CheckRun[] {
  return Array.from({ length: n }, (_, i) => {
    const at = new Date(Date.parse(CLOSED) + (i + 1) * 60_000).toISOString();
    return { id: 1000 + i, head_sha: `s${i}`, conclusion: 'success', event: 'push', created_at: at, run_started_at: at };
  });
}

/**
 * The sample run (#490's busy evening): chesamel-bot's pull request #9 for a
 * `role:developer` ticket, changing one component (in scope, not risky), while
 * a `production-red` issue closed 80 merges ago and every check since passed.
 */
function sample(o: { issues?: unknown[]; runs?: CheckRun[]; jobs?: (id: number) => Job[]; files?: unknown[]; reviews?: unknown[]; checks?: unknown[] } = {}) {
  const runs = o.runs ?? pushRuns(80);
  const head = runs.at(-1)?.head_sha ?? 'main0';
  const jobs = o.jobs ?? (() => PASSED);
  return [
    { match: '/pulls/9/files', body: o.files ?? [{ filename: 'src/components/atoms/Button.astro', status: 'modified' }] },
    { match: '/pulls/9/commits', body: [{ commit: { message: 'Button hover (#9)' } }] },
    { match: '/pulls/9/reviews', body: o.reviews ?? [] },
    { match: '/pulls/9', body: { head: { sha: 'h9', ref: '9-button' }, base: { sha: 'b9', ref: 'main' }, user: { login: 'chesamel-bot[bot]' }, body: 'Ticket: #9' } },
    { method: 'POST', match: '/graphql', body: { data: { repository: { pullRequest: { closingIssuesReferences: { nodes: [] } }, issue: { parent: null } } } } },
    { match: '/contents/site-agents/scopes.json', body: scopes },
    // #865: a wait a review clears is also looked up as the Project Manager's Approve in Slack, in the comments.
    { match: '/issues/9/comments', body: [] },
    { match: '/issues/9', body: { labels: [{ name: 'role:developer' }] } },
    { match: '/issues?state=all', body: o.issues ?? RED_ISSUES },
    { match: '/commits/main', body: { sha: head } },
    { match: '/actions/workflows/production-check.yml/runs', body: { workflow_runs: runs } },
    ...runs.map((r) => ({ match: jobsPath(r.id), body: { jobs: jobs(r.id) } })),
    { match: '/commits/h9/check-runs', body: { check_runs: o.checks ?? [] } },
    { method: 'POST', match: '/check-runs', status: 201, body: {} },
  ];
}

const isJobs = (c: Call) => /^\/actions\/runs\/\d+\/jobs/.test(c.path);
const posted = (calls: Call[]) => calls.filter((c) => c.method === 'POST' && c.path === '/check-runs');

test.describe('a sample run counts its calls (#676)', () => {
  test("the busy evening's run: 14 calls, not 92, with the same green Policy check", () => {
    const r = runPolicy({ PR_NUMBER: '9' }, sample());
    expect(r.status, r.out).toBe(0);
    // Before #676: the same reads plus one jobs call for each of the 80 lift candidates (92 in all, #490 counted 89 to 92).
    expect(r.calls.filter(isJobs)).toHaveLength(1);
    expect(r.calls.filter(isJobs)[0].path).toBe(jobsPath(1079)); // the newest candidate first
    // #1165: one more, the open `paused` issues (pause.ts).
    expect(r.calls.filter((c) => c.path === '/issues?state=open&labels=paused&per_page=100')).toHaveLength(1);
    expect(r.summary).toBe('This run: 14 GitHub calls (REST 12, GraphQL 2)\n\n');
    expect(posted(r.calls)).toHaveLength(1);
    expect(posted(r.calls)[0].body).toMatchObject({ name: 'Policy check', head_sha: 'h9', conclusion: 'success', external_id: '99' });
  });

  test('#1165: paused, the same green pull request is held, approval only', () => {
    const r = runPolicy({ PR_NUMBER: '9' }, [{ match: '/issues?state=open&labels=paused', body: [{ number: 77, state: 'open', labels: [{ name: 'paused' }] }] }, ...sample()]);
    expect(r.status, r.out).toBe(0);
    const body = posted(r.calls)[0].body as { conclusion: string; output: { title: string; summary: string } };
    expect(body.conclusion).toBe('failure');
    expect(body.output.title).toBe('Held while the team is paused (approval only)');
    expect(body.output.summary).toContain('paused by #77');
  });

  test('every candidate superseded: each is still read, and the hold stands as before', () => {
    const r = runPolicy({ PR_NUMBER: '9' }, sample({ jobs: () => SUPERSEDED }));
    expect(r.status, r.out).toBe(0);
    expect(r.calls.filter(isJobs)).toHaveLength(80);
    expect(posted(r.calls)[0].body).toMatchObject({ conclusion: 'failure' });
    expect(JSON.stringify(posted(r.calls)[0].body)).toContain('Production-red #300 is closed');
  });

  test('only older candidates loaded their pages: read newest first until one did', () => {
    const r = runPolicy({ PR_NUMBER: '9' }, sample({ jobs: (id) => (id >= 1077 ? SUPERSEDED : PASSED) }));
    expect(r.status, r.out).toBe(0);
    expect(r.calls.filter(isJobs).map((c) => c.path)).toEqual([jobsPath(1079), jobsPath(1078), jobsPath(1077), jobsPath(1076)]);
    expect(posted(r.calls)[0].body).toMatchObject({ conclusion: 'success' });
  });
});

// ---------------------------------------------------------------------------
// The hold reads less and decides the same.

const red = (over: Partial<RedIssue> = {}): RedIssue => ({ number: 300, state: 'closed', created_at: '2026-12-05T09:00:00Z', closed_at: CLOSED, ...over });

function getter(issues: RedIssue[], runs: CheckRun[], head: string, jobs: (id: number) => Job[], calls: string[]) {
  return (async (path: string) => {
    calls.push(path);
    if (path.startsWith('/issues')) return issues;
    if (path === '/commits/main') return { sha: head };
    if (path.startsWith('/actions/workflows/')) return { workflow_runs: runs.map((r) => ({ ...r })) };
    return { jobs: jobs(Number(path.match(/^\/actions\/runs\/(\d+)\/jobs/)?.[1])) };
  }) as <T>(path: string) => Promise<T>;
}

test.describe('readHold (#676)', () => {
  const runs = pushRuns(6);
  const head = runs.at(-1)!.head_sha;
  const scenarios: [string, RedIssue[], CheckRun[], (id: number) => Job[]][] = [
    ['no red issue ever', [], runs, () => PASSED],
    ['an open red issue', [red({ state: 'open', closed_at: null })], runs, () => PASSED],
    ['closed, every check loaded its pages', [red()], runs, () => PASSED],
    ['closed, every check superseded', [red()], runs, () => SUPERSEDED],
    ['closed, only the oldest loaded its pages', [red()], runs, (id) => (id === 1000 ? PASSED : SUPERSEDED)],
    ['closed, only the newest loaded its pages', [red()], runs, (id) => (id === 1005 ? PASSED : SUPERSEDED)],
    ['closed, the newest failed', [red()], runs.map((r) => (r.id === 1005 ? { ...r, conclusion: 'failure' } : r)), (id) => (id === 1002 ? PASSED : SUPERSEDED)],
    ['closed, nothing since', [red()], [], () => PASSED],
  ];
  for (const [name, issues, rs, jobs] of scenarios) {
    test(`decides as readCheckedHoldInput does: ${name}`, async () => {
      const full = productionHold(await readCheckedHoldInput(getter(issues, rs, head, jobs, [])));
      expect(await readHold(getter(issues, rs, head, jobs, []))).toEqual(full);
    });
  }

  test('stops at the first candidate, newest first, that loaded its pages', async () => {
    const calls: string[] = [];
    expect(await readHold(getter([red()], runs, head, (id) => (id === 1003 ? PASSED : SUPERSEDED), calls))).toBeNull();
    expect(calls.filter((c) => c.includes('/jobs'))).toEqual([jobsPath(1005), jobsPath(1004), jobsPath(1003)]);
  });

  test("production-hold.yml's reader still marks every candidate (liftedBy needs each)", async () => {
    const calls: string[] = [];
    await readCheckedHoldInput(getter([red()], runs, head, () => PASSED, calls));
    expect(calls.filter((c) => c.includes('/jobs'))).toHaveLength(6);
  });
});

// ---------------------------------------------------------------------------
// The head's checks: read only when a green `Agent review` could change the verdict.

test.describe("the head's checks (#676)", () => {
  const checkReads = (calls: Call[]) => calls.filter((c) => c.method === 'GET' && c.path.startsWith('/commits/h9/check-runs'));
  // No production-red issue ever: no hold.
  const noHold = { issues: [] };

  test('nothing a review clears: not read', () => {
    const r = runPolicy({ PR_NUMBER: '9' }, sample(noHold));
    expect(r.status, r.out).toBe(0);
    expect(checkReads(r.calls)).toHaveLength(0);
  });

  test('a rule path that waits for a review: read, and a green review still clears it', () => {
    const files = [{ filename: 'docs/agents/handoff.md', status: 'modified' }];
    const waits = runPolicy({ PR_NUMBER: '9' }, sample({ ...noHold, files }));
    expect(waits.status, waits.out).toBe(0);
    expect(checkReads(waits.calls)).toHaveLength(1);
    expect(posted(waits.calls)[0].body).toMatchObject({ conclusion: 'failure' });

    const green = ['Agent review', 'Build and test', 'URL parity on Preview', 'Cloudflare Pages'].map((name, i) => ({ id: i + 1, name, conclusion: 'success', app: { slug: 'chesamel-bot' } }));
    const cleared = runPolicy({ PR_NUMBER: '9' }, sample({ ...noHold, files, checks: green }));
    expect(cleared.status, cleared.out).toBe(0);
    expect(posted(cleared.calls)[0].body).toMatchObject({ conclusion: 'success' });
  });

  test("the Project Manager's approval on the head: not read", () => {
    const files = [{ filename: 'AGENTS.md', status: 'modified' }];
    const reviews = [{ user: { login: 'JagpalSinghKooner' }, state: 'APPROVED', commit_id: 'h9', submitted_at: '2026-12-07T10:00:00Z' }];
    const r = runPolicy({ PR_NUMBER: '9' }, sample({ ...noHold, files, reviews }));
    expect(r.status, r.out).toBe(0);
    expect(checkReads(r.calls)).toHaveLength(0);
    expect(posted(r.calls)[0].body).toMatchObject({ conclusion: 'success' });
  });

  test('waitsOnReview: exactly when agentReviewGreen changes the verdict', () => {
    const base: PolicyInput = { author: 'chesamel-bot[bot]', headSha: 'h', body: 'Ticket: #9', commitMessages: [], files: [], reviews: [], isChangeRequest: false };
    const cases: PolicyInput[] = [
      base,
      { ...base, files: [{ filename: 'docs/agents/handoff.md', status: 'modified' }] },
      { ...base, files: [{ filename: 'AGENTS.md', status: 'modified' }] },
      { ...base, files: [{ filename: 'AGENTS.md', status: 'modified' }, { filename: 'GLOSSARY.md', status: 'modified' }] },
      { ...base, files: [{ filename: 'GLOSSARY.md', status: 'modified' }], reviews: [{ user: 'JagpalSinghKooner', state: 'APPROVED', commit_id: 'h', submitted_at: '1' }] },
      { ...base, author: 'JagpalSinghKooner', files: [{ filename: 'GLOSSARY.md', status: 'modified' }] },
    ];
    for (const input of cases) {
      const without = evaluate(input);
      const changes = JSON.stringify(evaluate({ ...input, agentReviewGreen: true })) !== JSON.stringify(without);
      expect(waitsOnReview(without), JSON.stringify(input.files)).toBe(changes);
    }
  });
});

// ---------------------------------------------------------------------------
// The same result already on the head: not posted again.

test.describe('a result already posted on the head (#676)', () => {
  const files = [{ filename: 'docs/agents/handoff.md', status: 'modified' }];
  const issues: unknown[] = [];

  test('the same conclusion, title and summary from chesamel-bot: no second post', () => {
    const first = runPolicy({ PR_NUMBER: '9' }, sample({ issues, files }));
    const body = posted(first.calls)[0].body as { conclusion: string; output: { title: string; summary: string } };
    const before = { id: 7, name: 'Policy check', conclusion: body.conclusion, app: { slug: 'chesamel-bot' }, output: body.output };
    const again = runPolicy({ PR_NUMBER: '9' }, sample({ issues, files, checks: [before] }));
    expect(again.status, again.out).toBe(0);
    expect(posted(again.calls)).toHaveLength(0);
    expect(again.out).toContain('already on h9');

    // Anything different is posted: a changed summary, another App's check, or a newer different one.
    for (const checks of [
      [{ ...before, output: { ...body.output, summary: 'older' } }],
      [{ ...before, app: { slug: 'github-actions' } }],
      [before, { ...before, id: 8, conclusion: 'success' }],
    ]) {
      const r = runPolicy({ PR_NUMBER: '9' }, sample({ issues, files, checks }));
      expect(r.status, r.out).toBe(0);
      expect(posted(r.calls)).toHaveLength(1);
    }
  });

  test('lastPosted and samePosted', () => {
    const out = { title: 't', summary: 's' };
    const runs = [
      { id: 1, name: 'Policy check', conclusion: 'success', app: { slug: 'chesamel-bot' }, output: out },
      { id: 3, name: 'Policy check', conclusion: 'failure', app: { slug: 'github-actions' }, output: out },
      { id: 2, name: 'Agent review', conclusion: 'success', app: { slug: 'chesamel-bot' }, output: out },
    ];
    expect(lastPosted(runs)?.id).toBe(1);
    expect(samePosted(lastPosted(runs), 'success', out)).toBe(true);
    expect(samePosted(lastPosted(runs), 'failure', out)).toBe(false);
    expect(samePosted(lastPosted(runs), 'success', { title: 't', summary: 's2' })).toBe(false);
    expect(samePosted(null, 'success', out)).toBe(false);
    expect(lastPosted([])).toBeNull();
  });
});
