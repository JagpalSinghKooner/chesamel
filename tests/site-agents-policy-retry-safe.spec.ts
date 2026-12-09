import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { COMMENT_MARKER } from '../.github/policy/policy.ts';
import { withRetryUnlessApplied } from '../.github/policy/retry.ts';
import { alreadyRerunning } from '../.github/agents/review-rules.ts';

// #474 (follow-up from #371): the Policy check retries only its reads, so a
// 5xx after GitHub applied a write makes no second copy; and GitHub refusing a
// second `rerun-failed-jobs` because the run is already re-running counts as
// done, so the gate or sweep job that asked second stays green. Each script
// test runs the real script in its own Node process with fetch() stubbed, and
// setTimeout made instant so #371's backoff doesn't slow the suite.

interface Route {
  match: string;
  method?: string;
  status?: number;
  body?: unknown;
  /** Answer this route only this many times, then fall through to the next match. */
  times?: number;
}
interface Call {
  method: string;
  path: string;
  body: Record<string, unknown> | null;
}

function run(script: string, env: Record<string, string>, routes: Route[]) {
  const dir = mkdtempSync(join(tmpdir(), 'policy-retry-safe-'));
  try {
    const log = join(dir, 'calls.log');
    const summary = join(dir, 'summary.md');
    const output = join(dir, 'output');
    writeFileSync(log, '');
    writeFileSync(summary, '');
    writeFileSync(output, '');
    const stub = join(dir, 'stub.mjs');
    writeFileSync(
      stub,
      `import { appendFileSync } from 'node:fs';
const routes = ${JSON.stringify(routes)};
const used = routes.map(() => 0);
const realTimeout = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms, ...a) => realTimeout(fn, 0, ...a);
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url);
  const method = init.method ?? 'GET';
  const path = url.pathname.replace('/repos/owner/repo', '');
  appendFileSync(${JSON.stringify(log)}, JSON.stringify({ method, path, body: init.body ? JSON.parse(init.body) : null }) + '\\n');
  const i = routes.findIndex((r, n) => (r.method ?? 'GET') === method && (path + url.search).startsWith(r.match) && (r.times === undefined || used[n] < r.times));
  const r = i < 0 ? { body: method === 'GET' ? [] : {} } : routes[i];
  if (i >= 0) used[i]++;
  const status = r.status ?? 200;
  const text = typeof r.body === 'string' ? r.body : JSON.stringify(r.body ?? {});
  const type = typeof r.body === 'string' && status === 200 ? 'application/vnd.github.raw+json' : 'application/json';
  return new Response(status === 204 ? null : text, { status, headers: { 'content-type': type } });
};
`,
    );
    const res = spawnSync(process.execPath, ['--import', pathToFileURL(stub).href, resolve(script)], {
      env: { PATH: process.env.PATH ?? '', GITHUB_REPOSITORY: 'owner/repo', GITHUB_TOKEN: 'x', GITHUB_STEP_SUMMARY: summary, GITHUB_OUTPUT: output, ...env },
      encoding: 'utf8',
    });
    const calls: Call[] = readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
    return { status: res.status, out: `${res.stdout}${res.stderr}`, calls, summary: readFileSync(summary, 'utf8'), output: readFileSync(output, 'utf8') };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const count = (calls: Call[], method: string, path: string) => calls.filter((c) => c.method === method && c.path === path).length;

// ---------------------------------------------------------------------------
// 1. The Policy check: only reads retry; the comment looks for its marker first.

/**
 * chesamel-bot's pull request #7 with no ticket, changing AGENTS.md (a gate,
 * #430): it fails Role scope and the risky path, so run.ts posts a failing
 * `Policy check` and the approval comment. `extra` routes come first.
 */
function policy(extra: Route[]) {
  const scopes = readFileSync('site-agents/scopes.json', 'utf8');
  return run('.github/policy/run.ts', { CHECK_TOKEN: 'app', PR_NUMBER: '7', GITHUB_RUN_ID: '99' }, [
    ...extra,
    { match: '/pulls/7/files', body: [{ filename: 'AGENTS.md', status: 'modified' }], times: 1 },
    { match: '/pulls/7/', body: [] },
    { match: '/pulls/7', body: { head: { sha: 'abc123', ref: 'no-ticket' }, base: { sha: 'def456', ref: 'main' }, user: { login: 'chesamel-bot[bot]' }, body: '' } },
    { method: 'POST', match: '/graphql', body: { data: { repository: { pullRequest: { closingIssuesReferences: { nodes: [] } } } } } },
    { match: '/contents/site-agents/scopes.json', body: scopes },
    { method: 'POST', match: '/check-runs', status: 201, body: {} },
    { method: 'POST', match: '/issues/7/comments', status: 201, body: {} },
  ]);
}

const COMMENTS = '/issues/7/comments';
const MARKED = [{ body: `${COMMENT_MARKER}\n@JagpalSinghKooner, …` }];

test.describe('#474: the Policy check retries only its reads', () => {
  test('a GET that answers 5xx is tried again', () => {
    const r = policy([{ match: '/pulls/7', status: 502, body: 'Bad Gateway', times: 1 }]);
    expect(r.status, r.out).toBe(0);
    expect(count(r.calls, 'GET', '/pulls/7')).toBe(2);
    expect(count(r.calls, 'POST', '/check-runs')).toBe(1);
  });

  test('the GraphQL read that answers 5xx is tried again', () => {
    const r = policy([{ method: 'POST', match: '/graphql', status: 502, body: 'Bad Gateway', times: 1 }]);
    expect(r.status, r.out).toBe(0);
    expect(count(r.calls, 'POST', '/graphql')).toBe(2);
  });

  test('the Policy check POST that answers 5xx is not tried again: the check says it could not run, once', () => {
    const r = policy([{ method: 'POST', match: '/check-runs', status: 502, body: 'Bad Gateway' }]);
    expect(r.status).not.toBe(0);
    const checks = r.calls.filter((c) => c.method === 'POST' && c.path === '/check-runs');
    // The result once, then (main's catch) the could-not-run check once: neither retried.
    expect(checks).toHaveLength(2);
    expect((checks[0].body?.output as { title: string }).title).not.toBe('The policy check could not run');
    expect((checks[1].body?.output as { title: string }).title).toBe('The policy check could not run');
    expect(checks[1].body?.external_id).toBe('99');
  });

  // #1046: the first comments read is the Project Manager's Slack Approve record (none here), since it now clears their list.
  test('a comment POST that answers 5xx after GitHub posted it makes no second comment', () => {
    const r = policy([
      { match: COMMENTS, body: [], times: 2 },
      { method: 'POST', match: COMMENTS, status: 502, body: 'Bad Gateway', times: 1 },
      { match: COMMENTS, body: MARKED },
    ]);
    expect(r.status, r.out).toBe(0);
    expect(count(r.calls, 'POST', COMMENTS)).toBe(1);
    expect(count(r.calls, 'GET', COMMENTS)).toBe(3);
    expect(r.out).toContain('already posted');
  });

  test('a comment POST that answers 5xx before GitHub posted it is tried once more, after looking for the marker', () => {
    const r = policy([
      { match: COMMENTS, body: [] },
      { method: 'POST', match: COMMENTS, status: 502, body: 'Bad Gateway', times: 1 },
    ]);
    expect(r.status, r.out).toBe(0);
    expect(count(r.calls, 'POST', COMMENTS)).toBe(2);
    const order = r.calls.filter((c) => c.path === COMMENTS).map((c) => c.method);
    expect(order).toEqual(['GET', 'GET', 'POST', 'GET', 'POST']);
  });

  test('a comment already there before the run: nothing is posted', () => {
    const r = policy([{ match: COMMENTS, body: MARKED }]);
    expect(r.status, r.out).toBe(0);
    expect(count(r.calls, 'POST', COMMENTS)).toBe(0);
  });

  test("run.ts keeps #435's API-limit wait on every call, writes included", () => {
    const src = readFileSync('.github/policy/run.ts', 'utf8');
    expect(src).toContain("read ? await withRetry(() => fetchWithLimit(`${API}${path}`, req)) : await fetchWithLimit(`${API}${path}`, req)");
    expect(src).toContain('withRetryUnlessApplied(() => fetchWithLimit(');
  });
});

test.describe('#474: withRetryUnlessApplied', () => {
  const answers = (...statuses: number[]) => {
    let n = 0;
    return { call: async () => new Response(null, { status: statuses[Math.min(n++, statuses.length - 1)] }), calls: () => n };
  };
  const o = { sleep: async () => {}, log: () => {} };

  test('applied after a 5xx: stops with null, no second write', async () => {
    const a = answers(502, 201);
    expect(await withRetryUnlessApplied(a.call, async () => true, o)).toBeNull();
    expect(a.calls()).toBe(1);
  });

  test('not applied: tries again and returns the answer', async () => {
    const a = answers(502, 201);
    let looked = 0;
    const res = await withRetryUnlessApplied(a.call, async () => (looked++, false), o);
    expect(res?.status).toBe(201);
    expect(a.calls()).toBe(2);
    expect(looked).toBe(1);
  });

  test('the first answer is never second-guessed, and a 4xx is not retried', async () => {
    let looked = 0;
    const ok = answers(201);
    expect((await withRetryUnlessApplied(ok.call, async () => (looked++, true), o))?.status).toBe(201);
    const refused = answers(422, 201);
    expect((await withRetryUnlessApplied(refused.call, async () => (looked++, true), o))?.status).toBe(422);
    expect(looked).toBe(0);
  });

  test('the marker read failing never writes blind', async () => {
    const a = answers(502, 201);
    await expect(withRetryUnlessApplied(a.call, async () => Promise.reject(new Error('GET comments: 502')), o)).rejects.toThrow('GET comments: 502');
    expect(a.calls()).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// 2. A second `rerun-failed-jobs` refused because the run already re-runs counts as done.

const ALREADY = '{"message":"This workflow is already running","documentation_url":"https://docs.github.com/rest/actions/workflow-runs#re-run-failed-jobs-from-a-workflow-run","status":"403"}';
const NOT_ALLOWED = '{"message":"Resource not accessible by integration","status":"403"}';
const httpError = (status: number, body: string) => Object.assign(new Error(`POST /actions/runs/1/rerun-failed-jobs: ${status} ${body}`), { status });

test.describe('#474: alreadyRerunning', () => {
  test("only GitHub's 403 \"already running\" counts", () => {
    expect(alreadyRerunning(httpError(403, ALREADY))).toBe(true);
    expect(alreadyRerunning(httpError(403, NOT_ALLOWED))).toBe(false);
    expect(alreadyRerunning(httpError(409, ALREADY))).toBe(false);
    expect(alreadyRerunning(httpError(500, ALREADY))).toBe(false);
    expect(alreadyRerunning(new Error('already running'))).toBe(false);
    expect(alreadyRerunning(null)).toBe(false);
    expect(alreadyRerunning('403 already running')).toBe(false);
  });
});

const OLD = new Date(Date.now() - 60 * 60_000).toISOString();
const PULL = { number: 5, state: 'open', body: '', changed_files: 1, labels: [], user: { login: 'chesamel-bot[bot]' }, head: { sha: 'h1', ref: '5-x', repo: { full_name: 'owner/repo' } }, base: { sha: 'b1', ref: 'main' } };

/** The sweep, with #5's first CI attempt red an hour ago: it re-runs CI run 11. */
const sweep = (rerun: Route) =>
  run('.github/agents/review-sweep.ts', {}, [
    rerun,
    { match: '/pulls?state=open', body: [PULL] },
    { match: '/actions/workflows/review.yml/runs', body: { workflow_runs: [] } },
    { match: '/actions/workflows/usage-limit-wait.yml/runs', body: { workflow_runs: [] } },
    { match: '/actions/workflows/ci.yml/runs', body: { workflow_runs: [{ id: 11, status: 'completed', conclusion: 'failure', run_attempt: 1, display_title: '', updated_at: OLD }] } },
    { match: '/commits/h1/check-runs', body: { check_runs: [] } },
  ]);

/** The gate on CI's red first attempt (run 11) for #5. */
function gate(rerun: Route) {
  const dir = mkdtempSync(join(tmpdir(), 'policy-retry-safe-event-'));
  try {
    const event = join(dir, 'event.json');
    writeFileSync(event, JSON.stringify({ workflow_run: { id: 11, event: 'pull_request', conclusion: 'failure', run_attempt: 1, head_sha: 'h1', head_repository: { full_name: 'owner/repo' }, pull_requests: [{ number: 5 }] } }));
    return run('.github/agents/review-gate.ts', { GITHUB_EVENT_NAME: 'workflow_run', GITHUB_EVENT_PATH: event }, [rerun, { match: '/pulls/5', body: PULL }]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const RERUN = '/actions/runs/11/rerun-failed-jobs';

test.describe('#474: a re-run already running counts as done', () => {
  test('the sweep stays green when the gate re-ran it first', () => {
    const r = sweep({ method: 'POST', match: RERUN, status: 403, body: ALREADY });
    expect(r.status, r.out).toBe(0);
    expect(count(r.calls, 'POST', RERUN)).toBe(1);
    expect(r.summary).toContain('is already re-running (#474)');
  });

  test('the sweep still re-runs it when nobody did', () => {
    const r = sweep({ method: 'POST', match: RERUN, status: 201, body: {} });
    expect(r.status, r.out).toBe(0);
    expect(r.summary).toContain("re-ran the red first CI attempt's failed jobs once (Q7)");
  });

  test('the sweep still fails on any other refusal', () => {
    const r = sweep({ method: 'POST', match: RERUN, status: 403, body: NOT_ALLOWED });
    expect(r.status).not.toBe(0);
    expect(r.out).toContain('Resource not accessible by integration');
  });

  test('the gate stays green when a sweep re-ran it first, and starts no review', () => {
    const r = gate({ method: 'POST', match: RERUN, status: 403, body: ALREADY });
    expect(r.status, r.out).toBe(0);
    expect(r.summary).toContain('already re-running (#474)');
    expect(r.output).toContain('go=skip');
  });

  test('the gate still fails on any other refusal', () => {
    const r = gate({ method: 'POST', match: RERUN, status: 403, body: NOT_ALLOWED });
    expect(r.status).not.toBe(0);
  });

  test("the gate's #371 Policy re-run and the sweep's take the same rule", () => {
    const g = readFileSync('.github/agents/review-gate.ts', 'utf8');
    expect(g.match(/if \(!alreadyRerunning\(e\)\) throw e;/g)).toHaveLength(2);
    const s = readFileSync('.github/agents/review-sweep.ts', 'utf8');
    expect(s.match(/!\(await rerun\(action\.run\)\)/g)).toHaveLength(2);
    expect(s.match(/rerun-failed-jobs/g)).toHaveLength(1);
  });
});
