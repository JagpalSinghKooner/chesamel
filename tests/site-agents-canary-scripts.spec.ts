import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { encode, type RunSummary } from '../.github/agents/run-summary';
import type { WaitPayload } from '../.github/agents/usage-limit';

// #1289: the canary's scripts against a stand-in GitHub that logs every call.
// A canary posts one check run on its commit and nothing on any issue or pull
// request (canary-record.ts); on the usage limit it records nothing and passes
// a wait on; the wait's retry starts it again and a failed wait records a
// failure (usage-limit-retry.ts); kind `canary` starts each named workflow
// (dispatch.ts).

type Call = { method: string; path: string; body: unknown };
interface Ran {
  status: number | null;
  out: string;
  calls: Call[];
  output: string;
  summary: string;
}

function run(script: string, env: Record<string, string>, routes: Record<string, unknown> = {}, files: Record<string, string> = {}): Ran {
  const dir = mkdtempSync(join(tmpdir(), 'canary-scripts-'));
  try {
    const log = join(dir, 'calls.log');
    const output = join(dir, 'output.txt');
    const summary = join(dir, 'summary.md');
    for (const f of [log, output, summary]) writeFileSync(f, '');
    const named: Record<string, string> = {};
    for (const [key, content] of Object.entries(files)) {
      named[key] = join(dir, key);
      writeFileSync(named[key], content);
    }
    const stub = join(dir, 'stub.mjs');
    writeFileSync(
      stub,
      `import { appendFileSync } from 'node:fs';
const routes = ${JSON.stringify(routes)};
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url);
  const method = init.method ?? 'GET';
  const path = url.pathname.replace('/repos/o/r', '');
  appendFileSync(${JSON.stringify(log)}, JSON.stringify({ method, path, body: init.body ? JSON.parse(init.body) : null }) + '\\n');
  const key = method + ' ' + path;
  const body = key in routes ? routes[key] : method === 'GET' ? [] : {};
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
};
`,
    );
    const fileEnv = Object.fromEntries(Object.entries(env).map(([k, v]) => [k, v.startsWith('@') ? named[v.slice(1)] : v]));
    const res = spawnSync(process.execPath, ['--import', pathToFileURL(stub).href, resolve(script)], {
      env: { PATH: process.env.PATH ?? '', GITHUB_REPOSITORY: 'o/r', GITHUB_TOKEN: 't', GITHUB_RUN_ID: '42', GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: summary, ...fileEnv },
      encoding: 'utf8',
    });
    const calls = readFileSync(log, 'utf8')
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l) as Call);
    return { status: res.status, out: `${res.stdout}${res.stderr}`, calls, output: readFileSync(output, 'utf8'), summary: readFileSync(summary, 'utf8') };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const SHA = 'b'.repeat(40);
const RUN = 'https://github.com/o/r/actions/runs/42';
const summary = (finalMessage: string, extra: Partial<RunSummary> = {}): string => encode({ finalMessage, turns: 5, refused: [], ...extra });
const DEV = 'o/r/.github/workflows/role-developer.yml@refs/heads/main';
const REVIEW = 'o/r/.github/workflows/review.yml@refs/heads/main';
const record = (env: Record<string, string>, files: Record<string, string> = {}) =>
  run('.github/agents/canary-record.ts', { GITHUB_WORKFLOW_REF: DEV, SHA, OUTCOME: 'success', CAP: '', STARTED: '1000', ENDED: '1200', WAITS: '0', RUN_URL: RUN, ...env }, {}, files);
const writes = (calls: Call[]) => calls.filter((c) => c.method !== 'GET');
const PASS = '{"canary":"builder","files":"pass","git_status":"pass","check":"pass"}';

// #1337: a reset read from the real clock, so the test never depends on the
// hour it runs. Two whole hours ahead in UTC (60 to 120 minutes away), so a
// run that crosses the hour still sees it ahead and well under usage-limit.ts's
// 345 minutes: `resets 2pm (UTC)` at 12:xx UTC.
function resetSoon(now = new Date()): string {
  const hour = (now.getUTCHours() + 2) % 24;
  return `${hour % 12 || 12}${hour < 12 ? 'am' : 'pm'} (UTC)`;
}

test.describe('canary-record.ts', () => {
  test('a passing Developer canary posts one check run, on its commit, and nothing else', () => {
    const r = record({ SUMMARY: summary(`Done.\n${PASS}`) });
    expect(r.status, r.out).toBe(0);
    expect(writes(r.calls)).toEqual([
      {
        method: 'POST',
        path: '/check-runs',
        body: expect.objectContaining({ name: 'Canary (developer)', head_sha: SHA, status: 'completed', conclusion: 'success', details_url: RUN }),
      },
    ]);
    // Nothing on any issue or pull request, read or write.
    expect(r.calls.some((c) => /^\/(issues|pulls)\b/.test(c.path))).toBe(false);
  });

  test('over 20 turns records a failure', () => {
    const r = record({ OUTCOME: 'failure', CAP: 'turns', SUMMARY: summary('stopped') });
    expect(r.status, r.out).toBe(0);
    expect(writes(r.calls)).toHaveLength(1);
    expect(writes(r.calls)[0].body).toMatchObject({ name: 'Canary (developer)', conclusion: 'failure', output: { title: 'Over 20 turns' } });
  });

  test('over 10 minutes records a failure', () => {
    const r = record({ OUTCOME: 'failure', STARTED: '1000', ENDED: '1601', SUMMARY: '' });
    expect(writes(r.calls)[0].body).toMatchObject({ conclusion: 'failure', output: { title: 'Over 10 minutes' } });
  });

  test('on the usage limit it records nothing and passes a canary wait on, with no comment', () => {
    const r = record({ OUTCOME: 'failure', SUMMARY: summary(`You've hit your limit · resets ${resetSoon()}`) });
    expect(r.status, r.out).toBe(0);
    expect(writes(r.calls)).toEqual([]);
    const wait = JSON.parse(Buffer.from(r.output.match(/^wait=(.*)$/m)![1], 'base64').toString('utf8')) as WaitPayload;
    expect(wait).toMatchObject({ workflow: 'role-developer.yml', subject: 0, mode: 'canary', head: SHA, waits: 1, run_id: 42 });
  });

  test('a Reviewer canary reads its verdict file and posts Canary (reviewer)', () => {
    const r = record(
      { GITHUB_WORKFLOW_REF: REVIEW, SUMMARY: summary('ok'), VERDICT_FILE: '@verdict.json' },
      { 'verdict.json': '{"canary":"reviewer","command":"git diff --stat","result":"pass"}' },
    );
    expect(r.status, r.out).toBe(0);
    expect(writes(r.calls)).toEqual([{ method: 'POST', path: '/check-runs', body: expect.objectContaining({ name: 'Canary (reviewer)', conclusion: 'success' }) }]);
  });

  test('a Reviewer canary with no verdict file records a failure', () => {
    const r = record({ GITHUB_WORKFLOW_REF: REVIEW, SUMMARY: summary('ok'), VERDICT_FILE: 'verdict/missing.json' });
    expect(writes(r.calls)[0].body).toMatchObject({ name: 'Canary (reviewer)', conclusion: 'failure' });
  });
});

test.describe("usage-limit-retry.ts with a canary's wait", () => {
  const p: WaitPayload = { workflow: 'review.yml', subject: 0, mode: 'canary', head: SHA, waits: 1, until: '2026-12-10T22:40:00Z', run_id: 41 };
  const routes = { 'GET /actions/runs/41': { id: 41, created_at: '2026-12-10T17:00:00Z' }, 'GET /actions/workflows/review.yml/runs': { workflow_runs: [] } };

  test('the retry starts the canary again, reading no issue or pull request', () => {
    const r = run('.github/agents/usage-limit-retry.ts', { STEP: 'retry', PAYLOAD: JSON.stringify(p) }, routes);
    expect(r.status, r.out).toBe(0);
    expect(r.calls.some((c) => /^\/(issues|pulls|commits)\b/.test(c.path))).toBe(false);
    expect(writes(r.calls)).toEqual([{ method: 'POST', path: '/actions/workflows/review.yml/dispatches', body: { ref: 'main', inputs: { canary: 'true', waits: '1' } } }]);
  });

  test('a failed wait records the canary failed on its commit, and labels nothing', () => {
    const r = run('.github/agents/usage-limit-retry.ts', { STEP: 'failed', PAYLOAD: JSON.stringify({ ...p, workflow: 'role-developer.yml' }), RUN_URL: RUN }, routes);
    expect(r.status, r.out).toBe(0);
    expect(writes(r.calls)).toEqual([{ method: 'POST', path: '/check-runs', body: expect.objectContaining({ name: 'Canary (developer)', head_sha: SHA, conclusion: 'failure' }) }]);
  });
});

test.describe('dispatch.ts kind canary', () => {
  const event = (sender: string) =>
    JSON.stringify({ client_payload: { kind: 'canary', ticket: null, actor: 'chesamel-bot[bot]', message: 'after #1', canary: { sha: SHA, workflows: ['developer', 'reviewer'] } }, sender: { login: sender } });
  const routes = {
    'GET /actions/workflows': { workflows: ['role-developer.yml', 'review.yml'].map((f) => ({ path: `.github/workflows/${f}`, state: 'active' })) },
    'GET /commits/main': { sha: SHA },
  };

  test("chesamel-bot's canary starts the Developer's and the Reviewer's", () => {
    const r = run('.github/agents/dispatch.ts', { STEP: 'event', DRY_RUN: '1', GITHUB_EVENT_PATH: '@event.json' }, routes, { 'event.json': event('chesamel-bot[bot]') });
    expect(r.status, r.out).toBe(0);
    expect(r.summary).toContain('would start role-developer.yml {"mode":"canary"}');
    expect(r.summary).toContain('would start review.yml {"canary":"true"}');
  });

  test('anyone else is refused, loudly, and nothing starts', () => {
    const r = run('.github/agents/dispatch.ts', { STEP: 'event', DRY_RUN: '1', GITHUB_EVENT_PATH: '@event.json' }, routes, { 'event.json': event('github-actions[bot]') });
    expect(r.status).toBe(1);
    expect(r.summary).toContain('Refused (#1163)');
    expect(r.summary).not.toContain('would start');
  });
});
