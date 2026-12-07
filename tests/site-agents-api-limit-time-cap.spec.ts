import { test, expect } from '@playwright/test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
// Only pure files: usage-limit-github.ts loads github.ts, which throws with no
// GITHUB_TOKEN, as in CI's test job, and breaks every shard (#569).
import { apiLimitLogTest, logNamesApiLimit, logShowsApiWait, MAX_WAITS, MODEL_JOBS } from '../.github/agents/usage-limit.ts';
import { fetchWithLimit } from '../.github/agents/rate-limit.ts';

// #739 (the Project Manager, 7 Dec 2026: "retry automatically"): a model job
// (`Review`, `Coordinate`, `Design`) stopped by its time cap while github.ts
// was waiting for GitHub's API reset counts as the API limit: it waits
// through usage-limit-wait.yml with `reason: github-api`, sharing the 3-wait
// cap, instead of adding `needs-human`.

/** A stand-in GitHub for a script: routes answered in order of match, every call logged. */
interface Route {
  method?: string;
  match: string;
  status?: number;
  body?: unknown;
}

function runScript(script: string, env: Record<string, string>, routes: Route[]) {
  const dir = mkdtempSync(join(tmpdir(), 'api-limit-time-cap-'));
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
    const res = spawnSync(process.execPath, ['--import', stub, resolve(script)], {
      env: { PATH: process.env.PATH, GITHUB_REPOSITORY: 'owner/repo', GITHUB_TOKEN: 'x', GITHUB_OUTPUT: output, GITHUB_RUN_ID: '900', JOB_TOKEN: 'job', RUN_URL: 'https://run', ...env },
      encoding: 'utf8',
    });
    const calls = readFileSync(log, 'utf8').trim().split('\n').filter(Boolean);
    return { status: res.status, out: `${res.stdout}${res.stderr}`, calls, output: readFileSync(output, 'utf8') };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The lines fetchWithLimit logs, from rate-limit.ts itself, so a reworded notice fails here. */
async function loggedBy(headers: Record<string, string>): Promise<string> {
  const lines: string[] = [];
  let calls = 0;
  await fetchWithLimit('https://api.github.com/repos/owner/repo/issues/405', {}, {
    fetch: (async () => (calls++ === 0 ? new Response('{}', { status: 403, headers }) : new Response('{}', { status: 200 }))) as typeof fetch,
    sleep: async () => undefined,
    now: () => 1_000_000_000_000,
    log: (l) => lines.push(l),
  });
  return lines.join('\n');
}

const RESET_SOON = Math.floor(Date.now() / 1000) + 600;
const RATE_SPENT: Route = { match: '/rate_limit', body: { resources: { core: { limit: 5000, remaining: 0, reset: RESET_SOON }, graphql: { limit: 5000, remaining: 4000, reset: RESET_SOON } } } };
const RATE_FINE: Route = { match: '/rate_limit', body: { resources: { core: { limit: 5000, remaining: 3000, reset: RESET_SOON } } } };
const jobs = (name: string): Route => ({ match: '/actions/runs/900/jobs', body: { jobs: [{ id: 76, name: 'Gate' }, { id: 77, name }] } });
const LOG = (text: string): Route => ({ match: '/actions/jobs/77/logs', body: text });
const WAITING_LINE = `::notice::GET https://api.github.com/repos/owner/repo/issues/405: refused for GitHub's API limit (403); waiting 1805 seconds for the reset, then trying once more (#435)`;
const WAITING = LOG(`2026-12-07T10:00:00Z Reading the ticket\n2026-12-07T10:01:00Z ${WAITING_LINE}\n##[error]The job has exceeded the maximum execution time of 30m0s`);
const NOT_WAITING = LOG(`::warning::GET https://api.github.com/repos/owner/repo/issues/405: refused for GitHub's API limit, and the reset is unknown or over 60 minutes away: not waiting (#435, #790)\n##[error]The job has exceeded the maximum execution time of 30m0s`);
const SHA = 'a'.repeat(40);

const payload = (output: string) => {
  const wait = output.match(/^wait=(.+)$/m)?.[1];
  return wait ? JSON.parse(Buffer.from(wait, 'base64').toString('utf8')) : null;
};

test.describe('the log test', () => {
  test("rate-limit.ts's waiting notice is what a time-capped job's log is read for", async () => {
    const reset = String(Math.floor(1_000_000_000_000 / 1000) + 1800);
    const waiting = await loggedBy({ 'x-ratelimit-remaining': '0', 'x-ratelimit-limit': '5000', 'x-ratelimit-reset': reset });
    expect(logShowsApiWait(waiting), waiting).toBe(true);
    // It never says `API rate limit exceeded`, which is why a cut-off wait went unrecognised (#569's handoff).
    expect(logNamesApiLimit(waiting)).toBe(false);
  });

  test("rate-limit.ts's warning when it won't wait doesn't count", async () => {
    const tooFar = String(Math.floor(1_000_000_000_000 / 1000) + 3 * 3600);
    const warned = await loggedBy({ 'x-ratelimit-remaining': '0', 'x-ratelimit-limit': '5000', 'x-ratelimit-reset': tooFar });
    expect(warned).toContain("refused for GitHub's API limit");
    expect(logShowsApiWait(warned), warned).toBe(false);
  });

  test('a time cap reads for the wait; any other failure for the limit named', () => {
    expect(apiLimitLogTest(true)).toBe(logShowsApiWait);
    expect(apiLimitLogTest(false)).toBe(logNamesApiLimit);
    expect(logShowsApiWait('gh: API rate limit exceeded for installation ID 1 (HTTP 403)')).toBe(false);
    expect(logShowsApiWait('')).toBe(false);
    expect(logShowsApiWait(undefined)).toBe(false);
  });
});

interface Closeout {
  name: string;
  script: string;
  job: string;
  subject: number;
  env: Record<string, string>;
  base: Route[];
  expected: Record<string, unknown>;
}

/** Each close-out, its model job stopped by its 30-minute cap. */
const CLOSEOUTS: Closeout[] = [
  {
    name: 'review.yml verdict',
    script: '.github/agents/verdict.ts',
    job: MODEL_JOBS.review,
    subject: 452,
    env: { GO: 'review', PR_NUMBER: '452', SHA, TICKET: '405', AGENT_PR: 'true', RESULT: 'cancelled', MINUTES: '30', REASONS: '[]' },
    base: [
      { match: '/pulls/452', body: { state: 'open', head: { sha: SHA } } },
      { method: 'POST', match: '/issues/452/comments', status: 201 },
    ] as Route[],
    expected: { workflow: 'review.yml', subject: 452, mode: 'review', head: SHA },
  },
  {
    name: 'role-coordinator.yml apply',
    script: '.github/agents/coordinator-apply.ts',
    job: MODEL_JOBS.coordinator,
    subject: 405,
    env: { TICKET: '405', MODE: 'split', WAIT: 'success', RESULT: 'cancelled', MINUTES: '30' },
    base: [
      { match: '/issues/405', body: { number: 405, id: 1, title: 't', state: 'open', user: { login: 'JagpalSinghKooner' }, labels: [], body: '' } },
      { method: 'POST', match: '/issues/405/comments', status: 201 },
      { method: 'POST', match: '/issues/405/labels', status: 200, body: [] },
    ] as Route[],
    expected: { workflow: 'role-coordinator.yml', subject: 405, mode: 'split' },
  },
  {
    name: 'role-designer.yml apply',
    script: '.github/agents/designer-apply.ts',
    job: MODEL_JOBS.designer,
    subject: 405,
    env: { TICKET: '405', RUN_ID: '900', RESULT: 'cancelled', MINUTES: '30' },
    base: [
      { method: 'POST', match: '/issues/405/comments', status: 201 },
      { method: 'POST', match: '/issues/405/labels', status: 200, body: [] },
      { method: 'DELETE', match: '/labels/', status: 204 },
      { method: 'POST', match: '/dispatches', status: 204 },
      { match: '/issues/405', body: { number: 405, id: 1, title: 't', state: 'open', user: { login: 'chesamel-bot[bot]' }, labels: [{ name: 'in-progress' }, { name: 'role:designer' }], body: '' } },
    ] as Route[],
    expected: { workflow: 'role-designer.yml', subject: 405, mode: 'build' },
  },
];

for (const c of CLOSEOUTS) {
  test.describe(c.name, () => {
    test('time cap while github.ts waited, reading spent: waits with reason github-api, no needs-human', () => {
      const r = runScript(c.script, c.env, [RATE_SPENT, jobs(c.job), WAITING, ...c.base]);
      expect(r.status, r.out).toBe(0);
      expect(payload(r.output), r.out).toMatchObject({ ...c.expected, waits: 1, reason: 'github-api', run_id: 900 });
      expect(r.calls.some((x) => x.includes('/labels') && x.includes('needs-human'))).toBe(false);
      expect(r.calls.some((x) => x.startsWith('POST') && x.includes('/check-runs'))).toBe(false);
      expect(r.calls.find((x) => x.includes(`/issues/${c.subject}/comments`))).toContain("hit GitHub's API limit");
    });

    test('the same with a failure result counts too (a cap may end either way)', () => {
      const r = runScript(c.script, { ...c.env, RESULT: 'failure' }, [RATE_SPENT, jobs(c.job), WAITING, ...c.base]);
      expect(payload(r.output), r.out).toMatchObject({ waits: 1, reason: 'github-api' });
    });

    test('the wait counts on from WAITS (shared cap)', () => {
      const r = runScript(c.script, { ...c.env, WAITS: '2' }, [RATE_SPENT, jobs(c.job), WAITING, ...c.base]);
      expect(payload(r.output), r.out).toMatchObject({ waits: 3, reason: 'github-api' });
    });

    test(`after ${MAX_WAITS} waits: no wait, it stops for a person naming the limit`, () => {
      const r = runScript(c.script, { ...c.env, WAITS: String(MAX_WAITS) }, [RATE_SPENT, jobs(c.job), WAITING, ...c.base]);
      expect(r.output, r.out).not.toContain('wait=');
      expect(r.out).toContain(`after ${MAX_WAITS} waits`);
    });

    test('the log shows no wait for the reset: the time cap stands', () => {
      const r = runScript(c.script, c.env, [RATE_SPENT, jobs(c.job), LOG('Error: something else'), ...c.base]);
      expect(r.output, r.out).not.toContain('wait=');
      expect(r.calls.some((x) => x.includes('/actions/jobs/77/logs'))).toBe(true);
    });

    test("rate-limit.ts's warning that it won't wait: the time cap stands", () => {
      const r = runScript(c.script, c.env, [RATE_SPENT, jobs(c.job), NOT_WAITING, ...c.base]);
      expect(r.output, r.out).not.toContain('wait=');
    });

    test('the reading has calls left (the wait ended before the cap): the time cap stands, the log never fetched', () => {
      const r = runScript(c.script, c.env, [RATE_FINE, jobs(c.job), WAITING, ...c.base]);
      expect(r.output, r.out).not.toContain('wait=');
      expect(r.calls.some((x) => x.includes('/rate_limit'))).toBe(true);
      expect(r.calls.some((x) => x.includes('/logs'))).toBe(false);
    });

    test('a turn cap stops as before, without reading the API limit', () => {
      const r = runScript(c.script, { ...c.env, CAP: 'turns', MINUTES: '12' }, [RATE_SPENT, jobs(c.job), WAITING, ...c.base]);
      expect(r.output, r.out).not.toContain('wait=');
      expect(r.calls.some((x) => x.includes('/rate_limit'))).toBe(false);
    });
  });
}
