import { test, expect } from '@playwright/test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
// Only pure files: usage-limit-github.ts loads github.ts, which throws with no
// GITHUB_TOKEN, as in CI's test job, and breaks every shard (#569).
import { MAX_WAITS, WORK_JOB } from '../.github/agents/usage-limit.ts';

// #844 (the Project Manager, 7 Dec 2026: "retry automatically, as #739"): a
// builder Role's work job stopped by its 120-minute time cap while github.ts
// was waiting for GitHub's API reset counts as the API limit. report.ts checks
// the API-limit wait before whichCap stops it, and the run waits through
// usage-limit-wait.yml with `reason: github-api`, sharing the 3-wait cap.

interface Route {
  method?: string;
  match: string;
  status?: number;
  body?: unknown;
}

function runReport(env: Record<string, string>, routes: Route[]) {
  const dir = mkdtempSync(join(tmpdir(), 'api-limit-builder-time-cap-'));
  try {
    const log = join(dir, 'calls.log');
    const output = join(dir, 'output');
    writeFileSync(output, '');
    writeFileSync(log, '');
    const stub = join(dir, 'stub.mjs');
    writeFileSync(
      stub,
      `import { appendFileSync } from 'node:fs';
const routes = ${JSON.stringify(routes)};
globalThis.fetch = async (url, init = {}) => {
  const method = init.method ?? 'GET';
  appendFileSync(${JSON.stringify(log)}, method + ' ' + url + (init.body ? ' ' + init.body : '') + '\\n');
  const r = routes.find((r) => (r.method ?? 'GET') === method && url.includes(r.match));
  if (!r) return new Response('not stubbed', { status: 599 });
  const text = typeof r.body === 'string' ? r.body : JSON.stringify(r.body ?? {});
  return new Response(r.status === 204 ? null : text, { status: r.status ?? 200, headers: { 'content-type': typeof r.body === 'string' ? 'text/plain' : 'application/json' } });
};
`,
    );
    const res = spawnSync(process.execPath, ['--import', stub, resolve('.github/agents/report.ts')], {
      env: {
        PATH: process.env.PATH,
        GITHUB_REPOSITORY: 'owner/repo',
        GITHUB_TOKEN: 'x',
        GITHUB_OUTPUT: output,
        GITHUB_RUN_ID: '900',
        GITHUB_WORKFLOW_REF: 'owner/repo/.github/workflows/role-developer.yml@refs/heads/main',
        JOB_TOKEN: 'job',
        RUN_URL: 'https://run',
        TICKET: '405',
        MODE: 'build',
        RESULT: 'cancelled',
        MINUTES: '120',
        ...env,
      },
      encoding: 'utf8',
    });
    const calls = readFileSync(log, 'utf8').trim().split('\n').filter(Boolean);
    return { status: res.status, out: `${res.stdout}${res.stderr}`, calls, output: readFileSync(output, 'utf8') };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const RESET_SOON = Math.floor(Date.now() / 1000) + 600;
const RATE_SPENT: Route = { match: '/rate_limit', body: { resources: { core: { limit: 5000, remaining: 0, reset: RESET_SOON }, graphql: { limit: 5000, remaining: 4000, reset: RESET_SOON } } } };
const RATE_FINE: Route = { match: '/rate_limit', body: { resources: { core: { limit: 5000, remaining: 3000, reset: RESET_SOON } } } };
const JOBS: Route = { match: '/actions/runs/900/jobs', body: { jobs: [{ id: 76, name: 'Context' }, { id: 77, name: WORK_JOB }] } };
const LOG = (text: string): Route => ({ match: '/actions/jobs/77/logs', body: text });
const WAITING_LINE = `::notice::GET https://api.github.com/repos/owner/repo/issues/405: refused for GitHub's API limit (403); waiting 1805 seconds for the reset, then trying once more (#435)`;
const WAITING = LOG(`2026-12-07T10:00:00Z Building\n2026-12-07T11:40:00Z ${WAITING_LINE}\n##[error]The job has exceeded the maximum execution time of 2h0m0s`);
const NOT_WAITING = LOG(`::warning::GET https://api.github.com/repos/owner/repo/issues/405: refused for GitHub's API limit, and the reset is unknown or over 60 minutes away: not waiting (#435, #790)\n##[error]The job has exceeded the maximum execution time of 2h0m0s`);
const BASE: Route[] = [
  { match: '/issues/405', body: { number: 405, title: 't', state: 'open', user: { login: 'chesamel-bot[bot]' }, labels: [{ name: 'in-progress' }], body: '' } },
  { method: 'POST', match: '/issues/405/comments', status: 201 },
  { method: 'POST', match: '/issues/405/labels', status: 200, body: [] },
  { method: 'DELETE', match: '/labels/', status: 204 },
  { method: 'POST', match: '/dispatches', status: 204 },
  { match: '/pulls?state=open', body: [] },
];

const payload = (output: string) => {
  const wait = output.match(/^wait=(.+)$/m)?.[1];
  return wait ? JSON.parse(Buffer.from(wait, 'base64').toString('utf8')) : null;
};
const stoppedForPerson = (calls: string[]) => calls.some((c) => c.includes('/issues/405/labels') && c.includes('needs-human'));
const capComment = (calls: string[]) => calls.find((c) => c.includes('/issues/405/comments')) ?? '';

test.describe('report.ts: a builder time cap that cut off github.ts\'s wait for the reset (#844)', () => {
  test('reading spent, log shows the wait: waits with reason github-api, no needs-human, the slot kept', () => {
    const r = runReport({}, [RATE_SPENT, JOBS, WAITING, ...BASE]);
    expect(r.status, r.out).toBe(0);
    expect(payload(r.output), r.out).toMatchObject({ workflow: 'role-developer.yml', subject: 405, mode: 'build', waits: 1, reason: 'github-api', run_id: 900 });
    expect(stoppedForPerson(r.calls), r.out).toBe(false);
    expect(r.calls.some((c) => c.startsWith('DELETE')), r.out).toBe(false);
    expect(capComment(r.calls)).toContain("hit GitHub's API limit");
  });

  test('the same with a failure result counts too (a cap may end either way)', () => {
    const r = runReport({ RESULT: 'failure' }, [RATE_SPENT, JOBS, WAITING, ...BASE]);
    expect(payload(r.output), r.out).toMatchObject({ waits: 1, reason: 'github-api' });
  });

  test('every builder workflow and mode: the payload names its own', () => {
    const r = runReport({ MODE: 'fix', GITHUB_WORKFLOW_REF: 'owner/repo/.github/workflows/role-harness-developer.yml@refs/heads/main' }, [RATE_SPENT, JOBS, WAITING, ...BASE]);
    expect(payload(r.output), r.out).toMatchObject({ workflow: 'role-harness-developer.yml', mode: 'fix', reason: 'github-api' });
  });

  test('the wait counts on from WAITS (shared cap)', () => {
    const r = runReport({ WAITS: '2' }, [RATE_SPENT, JOBS, WAITING, ...BASE]);
    expect(payload(r.output), r.out).toMatchObject({ waits: 3, reason: 'github-api' });
  });

  test(`after ${MAX_WAITS} waits: no wait, it stops for a person naming the limit`, () => {
    const r = runReport({ WAITS: String(MAX_WAITS) }, [RATE_SPENT, JOBS, WAITING, ...BASE]);
    expect(r.output, r.out).not.toContain('wait=');
    expect(stoppedForPerson(r.calls)).toBe(true);
    expect(capComment(r.calls)).toContain(`after ${MAX_WAITS} waits`);
  });

  test('the log shows no wait for the reset: the time cap stands', () => {
    const r = runReport({}, [RATE_SPENT, JOBS, LOG('Error: tests failed'), ...BASE]);
    expect(r.output, r.out).not.toContain('wait=');
    expect(r.calls.some((c) => c.includes('/actions/jobs/77/logs'))).toBe(true);
    expect(stoppedForPerson(r.calls)).toBe(true);
    expect(capComment(r.calls)).toContain('the time cap');
  });

  test('a log naming the limit without the wait (any failure\'s test) is not enough under a time cap', () => {
    const r = runReport({}, [RATE_SPENT, JOBS, LOG('gh: API rate limit exceeded for installation ID 1 (HTTP 403)\n##[error]The job has exceeded the maximum execution time of 2h0m0s'), ...BASE]);
    expect(r.output, r.out).not.toContain('wait=');
    expect(capComment(r.calls)).toContain('the time cap');
  });

  test("rate-limit.ts's warning that it won't wait: the time cap stands", () => {
    const r = runReport({}, [RATE_SPENT, JOBS, NOT_WAITING, ...BASE]);
    expect(r.output, r.out).not.toContain('wait=');
    expect(capComment(r.calls)).toContain('the time cap');
  });

  test('the reading has calls left: the time cap stands, the log never fetched', () => {
    const r = runReport({}, [RATE_FINE, JOBS, WAITING, ...BASE]);
    expect(r.output, r.out).not.toContain('wait=');
    expect(r.calls.some((c) => c.includes('/rate_limit'))).toBe(true);
    expect(r.calls.some((c) => c.includes('/logs'))).toBe(false);
    expect(capComment(r.calls)).toContain('the time cap');
  });

  test('no JOB_TOKEN: the log is not read, the time cap stands', () => {
    const r = runReport({ JOB_TOKEN: '' }, [RATE_SPENT, JOBS, WAITING, ...BASE]);
    expect(r.output, r.out).not.toContain('wait=');
    expect(capComment(r.calls)).toContain('the time cap');
  });

  test('a turn cap stops as before, without reading the API limit', () => {
    const r = runReport({ CAP: 'turns', MINUTES: '40' }, [RATE_SPENT, JOBS, WAITING, ...BASE]);
    expect(r.output, r.out).not.toContain('wait=');
    expect(r.calls.some((c) => c.includes('/rate_limit'))).toBe(false);
    expect(capComment(r.calls)).toContain('the turn cap');
  });
});
