import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { MAX_LIMIT_WAIT_MINUTES, fetchWithLimit, limitWaitMs, rateLimited, type LimitDeps } from '../.github/agents/rate-limit.ts';
import { droppedComment, droppedFrom, shortError } from '../.github/agents/forward-rules.ts';
import { MAX_WAITS, apiLimitPlan, logNamesApiLimit, waitComment, waitFailedComment, waitPayloadProblem, type WaitPayload } from '../.github/agents/usage-limit.ts';

// #435: runs wait out GitHub's API limit instead of failing or stalling.

const NOW = Date.parse('2026-12-05T21:47:00Z');
const sec = (ms: number) => String(Math.floor(ms / 1000));
const h = (o: Record<string, string>) => new Headers(o);

test.describe('rateLimited and limitWaitMs (decision 1)', () => {
  test('403 or 429 with 0 left, or with retry-after, is the limit', () => {
    expect(rateLimited(403, h({ 'x-ratelimit-remaining': '0' }))).toBe(true);
    expect(rateLimited(429, h({ 'x-ratelimit-remaining': '0' }))).toBe(true);
    expect(rateLimited(403, h({ 'retry-after': '30' }))).toBe(true);
    expect(rateLimited(429, h({ 'retry-after': '30' }))).toBe(true);
  });

  test('any other refusal is not', () => {
    expect(rateLimited(403, h({ 'x-ratelimit-remaining': '12' }))).toBe(false);
    expect(rateLimited(403, h({}))).toBe(false);
    expect(rateLimited(404, h({ 'x-ratelimit-remaining': '0' }))).toBe(false);
    expect(rateLimited(500, h({ 'retry-after': '5' }))).toBe(false);
  });

  test('waits until the reset, or retry-after, plus 5 seconds', () => {
    expect(limitWaitMs(h({ 'x-ratelimit-reset': sec(NOW + 600_000) }), NOW)).toBe(605_000);
    expect(limitWaitMs(h({ 'retry-after': '60', 'x-ratelimit-reset': sec(NOW + 600_000) }), NOW)).toBe(65_000);
    expect(limitWaitMs(h({ 'x-ratelimit-reset': sec(NOW - 10_000) }), NOW)).toBe(5_000);
  });

  test('never over 60 minutes, and not without a reset', () => {
    expect(MAX_LIMIT_WAIT_MINUTES).toBe(60);
    expect(limitWaitMs(h({ 'x-ratelimit-reset': sec(NOW + 59 * 60_000) }), NOW)).toBe(59 * 60_000 + 5_000);
    expect(limitWaitMs(h({ 'x-ratelimit-reset': sec(NOW + 61 * 60_000) }), NOW)).toBeNull();
    expect(limitWaitMs(h({}), NOW)).toBeNull();
  });
});

test.describe('fetchWithLimit (decision 1)', () => {
  const limited = () => new Response('{"message":"API rate limit exceeded for installation"}', { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': sec(NOW + 120_000) } });
  function deps(responses: (() => Response)[]) {
    const calls: string[] = [];
    const slept: number[] = [];
    const d: LimitDeps = {
      fetch: (async (url: string) => {
        calls.push(url);
        return responses[calls.length - 1]();
      }) as typeof fetch,
      sleep: async (ms) => void slept.push(ms),
      now: () => NOW,
      log: () => undefined,
    };
    return { d, calls, slept };
  }

  test('a refused call waits for the reset and is tried once more', async () => {
    const { d, calls, slept } = deps([limited, () => new Response('{}', { status: 200 })]);
    const res = await fetchWithLimit('https://api.github.com/x', {}, d);
    expect(res.status).toBe(200);
    expect(calls).toHaveLength(2);
    expect(slept).toEqual([125_000]);
  });

  test('refused again: fails as before, no third try', async () => {
    const { d, calls } = deps([limited, limited, limited]);
    expect((await fetchWithLimit('https://api.github.com/x', {}, d)).status).toBe(403);
    expect(calls).toHaveLength(2);
  });

  test('a reset over an hour away: no wait, fails as before', async () => {
    const far = () => new Response('', { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': sec(NOW + 2 * 3600_000) } });
    const { d, calls, slept } = deps([far]);
    expect((await fetchWithLimit('https://api.github.com/x', {}, d)).status).toBe(403);
    expect(calls).toHaveLength(1);
    expect(slept).toEqual([]);
  });

  test('any other answer passes straight through', async () => {
    const { d, calls } = deps([() => new Response('', { status: 404 })]);
    expect((await fetchWithLimit('https://api.github.com/x', {}, d)).status).toBe(404);
    expect(calls).toHaveLength(1);
  });
});

test.describe('every client waits (decision 1)', () => {
  test("the Policy check's copy is the same file", () => {
    expect(readFileSync('.github/policy/rate-limit.ts', 'utf8')).toBe(readFileSync('.github/agents/rate-limit.ts', 'utf8'));
  });

  for (const file of ['.github/agents/github.ts', '.github/policy/hold-run.ts', '.github/policy/run.ts']) {
    test(`${file} calls GitHub through fetchWithLimit`, () => {
      const src = readFileSync(file, 'utf8');
      expect(src).toContain('fetchWithLimit(');
      expect(src).not.toMatch(/[^.\w]fetch\(/);
    });
  }
});

/** A stand-in GitHub for a script: routes answered in order of match, every call logged. */
interface Route {
  method?: string;
  match: string;
  status?: number;
  headers?: Record<string, string>;
  body?: unknown;
  /** Answer this way only this many times, then fall through to the next route. */
  times?: number;
}

function runScript(script: string, env: Record<string, string>, routes: Route[]) {
  const dir = mkdtempSync(join(tmpdir(), 'api-limit-'));
  try {
    const log = join(dir, 'calls.log');
    const output = join(dir, 'output');
    writeFileSync(output, '');
    const stub = join(dir, 'stub.mjs');
    writeFileSync(
      stub,
      `import { appendFileSync } from 'node:fs';
const routes = ${JSON.stringify(routes)};
const used = routes.map(() => 0);
const realTimeout = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms, ...a) => { if (ms > 1000) appendFileSync(${JSON.stringify(log)}, 'SLEEP ' + ms + '\\n'); return realTimeout(fn, 0, ...a); };
globalThis.fetch = async (url, init = {}) => {
  const method = init.method ?? 'GET';
  appendFileSync(${JSON.stringify(log)}, method + ' ' + url + (init.body ? ' ' + init.body : '') + '\\n');
  const i = routes.findIndex((r, n) => (r.method ?? 'GET') === method && url.includes(r.match) && (r.times === undefined || used[n] < r.times));
  if (i < 0) return new Response('not stubbed', { status: 599 });
  used[i]++;
  const r = routes[i];
  const text = typeof r.body === 'string' ? r.body : JSON.stringify(r.body ?? {});
  return new Response(r.status === 204 ? null : text, { status: r.status ?? 200, headers: { 'content-type': typeof r.body === 'string' ? 'text/plain' : 'application/json', ...(r.headers ?? {}) } });
};
`,
    );
    const res = spawnSync(process.execPath, ['--import', stub, resolve(script)], {
      env: { PATH: process.env.PATH, GITHUB_REPOSITORY: 'owner/repo', GITHUB_TOKEN: 'x', GITHUB_OUTPUT: output, GITHUB_RUN_ID: '900', ...env },
      encoding: 'utf8',
    });
    let calls: string[] = [];
    try {
      calls = readFileSync(log, 'utf8').trim().split('\n');
    } catch {
      calls = [];
    }
    return { status: res.status, out: `${res.stdout}${res.stderr}`, calls, output: readFileSync(output, 'utf8') };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const RESET_SOON = String(Math.floor(Date.now() / 1000) + 30);
const LIMITED: Omit<Route, 'match'> = { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': RESET_SOON }, body: '{"message":"API rate limit exceeded for installation ID 1"}' };

test.describe('the forwarder (decisions 5 to 7)', () => {
  function forward(routes: Route[]) {
    const dir = mkdtempSync(join(tmpdir(), 'forward-event-'));
    const eventPath = join(dir, 'event.json');
    // The Project Manager takes needs-human off #365, as on 5 Dec.
    writeFileSync(eventPath, JSON.stringify({ action: 'unlabeled', sender: { login: 'JagpalSinghKooner' }, label: { name: 'needs-human' }, issue: { number: 365, labels: [] } }));
    try {
      return runScript('.github/agents/forward.ts', { GITHUB_EVENT_NAME: 'issues', GITHUB_EVENT_PATH: eventPath, GITHUB_SERVER_URL: 'https://github.com' }, routes);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  test("refused by the job token's limit: waits, retries and forwards", () => {
    const r = forward([{ method: 'POST', match: '/dispatches', ...LIMITED, times: 1 }, { method: 'POST', match: '/dispatches', status: 204 }]);
    expect(r.status, r.out).toBe(0);
    expect(r.calls.filter((c) => c.startsWith('POST'))).toHaveLength(2);
    expect(r.calls.some((c) => c.startsWith('SLEEP'))).toBe(true);
    expect(r.calls.some((c) => c.includes('/comments'))).toBe(false);
  });

  test('still refused: comments on the ticket and stays red', () => {
    const r = forward([{ method: 'POST', match: '/dispatches', ...LIMITED }, { method: 'POST', match: '/issues/365/comments', status: 201 }]);
    expect(r.status, r.out).not.toBe(0);
    const comment = r.calls.find((c) => c.includes('/issues/365/comments'));
    expect(comment).toContain('@JagpalSinghKooner, your restart (needs-human removed from #365)');
    expect(comment).toContain("didn't reach the dispatcher");
    expect(comment).toContain('https://github.com/owner/repo/actions/runs/900');
  });

  test("the comment refused too: red, as before", () => {
    const r = forward([{ method: 'POST', match: '/dispatches', ...LIMITED }, { method: 'POST', match: '/comments', status: 403, body: '{"message":"Resource not accessible by integration"}' }]);
    expect(r.status, r.out).not.toBe(0);
    expect(r.out).toContain("Couldn't comment on #365 either");
  });

  test('droppedFrom: the ticket, else a merged pull request, else nothing', () => {
    expect(droppedFrom({ kind: 'restart', ticket: 405, actor: 'JagpalSinghKooner', message: 'https://c' }, 'e')?.subject).toBe(405);
    expect(droppedFrom({ kind: 'merged', ticket: null, actor: 'chesamel-bot[bot]', message: '440' }, 'e')?.subject).toBe(440);
    expect(droppedFrom({ kind: 'manual', ticket: null, actor: 'JagpalSinghKooner', message: 'run by hand' }, 'e')).toBeNull();
  });

  test("droppedComment quotes one line of the error, without backticks", () => {
    expect(shortError('a `b`\n c')).toBe("a 'b' c");
    expect(shortError('x'.repeat(400))).toHaveLength(300);
    const c = droppedComment({ subject: 405, kind: 'restart', event: 'https://c', error: 'POST /dispatches: 403' }, 'https://run');
    expect(c).toContain("@JagpalSinghKooner, your restart (https://c) didn't reach the dispatcher: `POST /dispatches: 403`. Re-run https://run from your account, or comment again");
  });
});

test.describe('a Role run that died on the limit (decisions 3 and 4)', () => {
  const now = new Date(NOW);
  const spent = [{ remaining: 0, reset: NOW / 1000 + 600 }, { remaining: 4900, reset: NOW / 1000 + 600 }];

  test('both agree: waits until 5 minutes after the reset, reason github-api', () => {
    const p = apiLimitPlan({ resources: spent, logHit: true, now, waitsSoFar: 0 });
    expect(p).toMatchObject({ do: 'wait', wait: 1, reason: 'github-api' });
    if (p.do === 'wait') expect(p.until.toISOString()).toBe('2026-12-05T22:02:00.000Z');
  });

  test('only one agrees: a real failure', () => {
    expect(apiLimitPlan({ resources: spent, logHit: false, now, waitsSoFar: 0 })).toEqual({ do: 'none' });
    expect(apiLimitPlan({ resources: [{ remaining: 3, reset: NOW / 1000 + 600 }], logHit: true, now, waitsSoFar: 0 })).toEqual({ do: 'none' });
    // 0 left but the reset already passed.
    expect(apiLimitPlan({ resources: [{ remaining: 0, reset: NOW / 1000 - 5 }], logHit: true, now, waitsSoFar: 0 })).toEqual({ do: 'none' });
  });

  test('the 3-wait cap is shared with the Claude usage limit', () => {
    expect(apiLimitPlan({ resources: spent, logHit: true, now, waitsSoFar: MAX_WAITS - 1 })).toMatchObject({ do: 'wait', wait: MAX_WAITS });
    expect(apiLimitPlan({ resources: spent, logHit: true, now, waitsSoFar: MAX_WAITS })).toMatchObject({ do: 'escalate' });
  });

  test("the log names the limit as gh and GitHub's API print it", () => {
    expect(logNamesApiLimit('gh: API rate limit exceeded for installation ID 1 (HTTP 403)')).toBe(true);
    expect(logNamesApiLimit('Error: something else')).toBe(false);
  });

  test('the payload carries the reason; older payloads read as claude', () => {
    const base: WaitPayload = { workflow: 'role-developer.yml', subject: 405, mode: 'build', waits: 1, until: '2026-12-05T22:02:00Z', run_id: 900 };
    expect(waitPayloadProblem(base)).toBeNull();
    expect(waitPayloadProblem({ ...base, reason: 'github-api' })).toBeNull();
    expect(waitPayloadProblem({ ...base, reason: 'claude' })).toBeNull();
    expect(waitPayloadProblem({ ...base, reason: 'other' as never })).toContain('reason');
    expect(waitFailedComment({ pm: 'JagpalSinghKooner', p: { ...base, reason: 'github-api' }, run: 'r' })).toContain("waited for GitHub's API limit");
    expect(waitFailedComment({ pm: 'JagpalSinghKooner', p: base, run: 'r' })).toContain('waited for the Claude usage limit');
  });

  test('the wait comment names the limit and wait n of 3', () => {
    const c = waitComment({ who: "The Developer's build run on #405", until: new Date('2026-12-05T22:02:00Z'), resets: '2026-12-05 21:57 UTC', wait: 2, run: 'r', reason: 'github-api' });
    expect(c).toContain("hit GitHub's API limit (resets 2026-12-05 21:57 UTC)");
    expect(c).toContain(`wait 2 of ${MAX_WAITS} (#435)`);
  });

  function report(routes: Route[], env: Record<string, string> = {}) {
    return runScript(
      '.github/agents/report.ts',
      { TICKET: '405', MODE: 'build', RESULT: 'failure', MINUTES: '12', RUN_URL: 'https://run', GITHUB_WORKFLOW_REF: 'owner/repo/.github/workflows/role-developer.yml@refs/heads/main', JOB_TOKEN: 'job', ...env },
      [
        { match: '/issues/405', body: { number: 405, title: 't', state: 'open', user: { login: 'chesamel-bot[bot]' }, labels: [{ name: 'in-progress' }], body: '' } },
        ...routes,
        { method: 'POST', match: '/issues/405/comments', status: 201 },
        { method: 'POST', match: '/issues/405/labels', status: 200, body: [] },
        { method: 'DELETE', match: '/labels/', status: 204 },
        { method: 'POST', match: '/dispatches', status: 204 },
        { match: '/pulls?state=open', body: [] },
      ],
    );
  }
  const RATE_SPENT: Route = { match: '/rate_limit', body: { resources: { core: { limit: 5000, remaining: 0, reset: Number(RESET_SOON) }, graphql: { limit: 5000, remaining: 4000, reset: Number(RESET_SOON) } } } };
  const RATE_FINE: Route = { match: '/rate_limit', body: { resources: { core: { limit: 5000, remaining: 3000, reset: Number(RESET_SOON) } } } };
  const JOBS: Route = { match: '/actions/runs/900/jobs', body: { jobs: [{ id: 77, name: 'Work the ticket' }] } };
  const LOG = (text: string): Route => ({ match: '/actions/jobs/77/logs', body: text });

  test('both agree: the wait starts with reason github-api, no needs-human, the slot kept', () => {
    const r = report([RATE_SPENT, JOBS, LOG('gh: API rate limit exceeded for installation ID 1 (HTTP 403)')]);
    expect(r.status, r.out).toBe(0);
    const wait = r.output.match(/^wait=(.+)$/m)?.[1];
    expect(wait, r.out).toBeTruthy();
    expect(JSON.parse(Buffer.from(wait!, 'base64').toString('utf8'))).toMatchObject({ workflow: 'role-developer.yml', subject: 405, mode: 'build', waits: 1, reason: 'github-api', run_id: 900 });
    expect(r.calls.some((c) => c.includes('/labels') && c.includes('needs-human'))).toBe(false);
    expect(r.calls.some((c) => c.startsWith('DELETE'))).toBe(false);
    expect(r.calls.find((c) => c.includes('/issues/405/comments'))).toContain("hit GitHub's API limit");
  });

  test('the reading agrees but the log does not: needs-human, as today', () => {
    const r = report([RATE_SPENT, JOBS, LOG('Error: tests failed')]);
    expect(r.status, r.out).toBe(0);
    expect(r.output).not.toContain('wait=');
    expect(r.calls.some((c) => c.includes('/issues/405/labels') && c.includes('needs-human'))).toBe(true);
  });

  test('the log agrees but the reading does not: needs-human, and the log is never fetched', () => {
    const r = report([RATE_FINE, JOBS, LOG('API rate limit exceeded')]);
    expect(r.output).not.toContain('wait=');
    expect(r.calls.some((c) => c.includes('/logs'))).toBe(false);
    expect(r.calls.some((c) => c.includes('/issues/405/labels') && c.includes('needs-human'))).toBe(true);
  });

  test('no JOB_TOKEN (the workflow part not in yet): a real failure, as today', () => {
    const r = report([RATE_SPENT, JOBS, LOG('API rate limit exceeded')], { JOB_TOKEN: '' });
    expect(r.output).not.toContain('wait=');
    expect(r.calls.some((c) => c.includes('/issues/405/labels') && c.includes('needs-human'))).toBe(true);
  });

  test('a fourth limit hit escalates (shared cap)', () => {
    const r = report([RATE_SPENT, JOBS, LOG('API rate limit exceeded')], { WAITS: '3' });
    expect(r.output).not.toContain('wait=');
    expect(r.calls.find((c) => c.includes('/issues/405/comments'))).toContain(`after ${MAX_WAITS} waits`);
  });
});
