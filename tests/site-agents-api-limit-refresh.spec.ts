import { test, expect } from '@playwright/test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parse } from 'yaml';
// Only pure files: usage-limit-github.ts loads github.ts, which throws with no
// GITHUB_TOKEN, as in CI's test job, and breaks every shard (#569).
import { MAX_WAITS, MODEL_JOBS, WORK_JOB } from '../.github/agents/usage-limit.ts';

// #845 (the Project Manager, 7 Dec 2026: "yes, as the other Coordinator modes
// and #739"): a Coordinator `refresh` run (#633) that fails, or hits its time
// cap, on GitHub's API limit waits through usage-limit-wait.yml with
// `reason: github-api`, sharing the 3-wait cap and holding its slot, as the
// usage-limit wait does, instead of adding `needs-human`. refresh-apply.ts
// takes the same path as coordinator-apply.ts (#569, #739).

/** A stand-in GitHub for the script: routes answered in order of match, every call logged. */
interface Route {
  method?: string;
  match: string;
  status?: number;
  body?: unknown;
}

function runRefresh(env: Record<string, string>, routes: Route[]) {
  const dir = mkdtempSync(join(tmpdir(), 'api-limit-refresh-'));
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
    const res = spawnSync(process.execPath, ['--import', stub, resolve('.github/agents/refresh-apply.ts')], {
      env: { PATH: process.env.PATH, GITHUB_REPOSITORY: 'owner/repo', GITHUB_TOKEN: 'x', GITHUB_OUTPUT: output, GITHUB_RUN_ID: '900', JOB_TOKEN: 'job', RUN_URL: 'https://run', TICKET: '405', MAIN_SHA: 'abcdef1234567', ...env },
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
const jobs = (name: string): Route => ({ match: '/actions/runs/900/jobs', body: { jobs: [{ id: 76, name: 'Gate' }, { id: 77, name }] } });
const LOG = (text: string): Route => ({ match: '/actions/jobs/77/logs', body: text });
/** A failed job's log naming the limit (#435's test). */
const HIT = LOG('gh: API rate limit exceeded for installation ID 1 (HTTP 403)');
/** A time-capped job's log showing github.ts waiting for the reset (#739's test). */
const WAITING = LOG(
  `2026-12-07T10:01:00Z ::notice::GET https://api.github.com/repos/owner/repo/issues/405: refused for GitHub's API limit (403); waiting 1805 seconds for the reset, then trying once more (#435)\n##[error]The job has exceeded the maximum execution time of 30m0s`,
);
const BASE: Route[] = [
  { match: '/issues/405', body: { number: 405, id: 1, title: 't', state: 'open', user: { login: 'chesamel-bot[bot]' }, labels: [{ name: 'in-progress' }, { name: 'stale' }, { name: 'ready-for-agent' }, { name: 'role:developer' }], body: '', created_at: '2026-12-07T00:00:00Z' } },
  { method: 'POST', match: '/issues/405/comments', status: 201 },
  { method: 'POST', match: '/issues/405/labels', status: 200, body: [] },
  { method: 'DELETE', match: '/labels/', status: 204 },
];
const FAILED = { RESULT: 'failure', MINUTES: '12' };
const TIME_CAP = { RESULT: 'cancelled', MINUTES: '30' };

const payload = (output: string) => {
  const wait = output.match(/^wait=(.+)$/m)?.[1];
  return wait ? JSON.parse(Buffer.from(wait, 'base64').toString('utf8')) : null;
};
const addsNeedsHuman = (calls: string[]) => calls.some((x) => x.startsWith('POST') && x.includes('/issues/405/labels') && x.includes('needs-human'));
const removes = (calls: string[], label: string) => calls.some((x) => x.startsWith('DELETE') && x.includes(`/labels/${label}`));

test("role-coordinator.yml: the refresh closes out in the apply job's closeout step, with its own token as JOB_TOKEN", () => {
  const apply = parse(readFileSync('.github/workflows/role-coordinator.yml', 'utf8')).jobs.apply;
  expect(apply.permissions.actions).toBe('read');
  const closeout = apply.steps.find((s: { id?: string }) => s.id === 'closeout');
  expect(closeout.run).toContain('node .github/agents/refresh-apply.ts');
  expect(closeout.env.JOB_TOKEN).toBe('${{ github.token }}');
  expect(MODEL_JOBS.coordinator).toBe(parse(readFileSync('.github/workflows/role-coordinator.yml', 'utf8')).jobs.work.name);
});

for (const [name, env, log] of [
  ['a failed run whose log names the limit', FAILED, HIT],
  ['a time cap that cut off github.ts waiting for the reset', TIME_CAP, WAITING],
] as const) {
  test.describe(`refresh-apply.ts: ${name}`, () => {
    test('waits with reason github-api, keeping its slot and stale, no needs-human', () => {
      const r = runRefresh(env, [RATE_SPENT, jobs(MODEL_JOBS.coordinator), log, ...BASE]);
      expect(r.status, r.out).toBe(0);
      expect(payload(r.output), r.out).toMatchObject({ workflow: 'role-coordinator.yml', subject: 405, mode: 'refresh', waits: 1, reason: 'github-api', run_id: 900 });
      expect(addsNeedsHuman(r.calls), r.calls.join('\n')).toBe(false);
      expect(removes(r.calls, 'in-progress'), r.calls.join('\n')).toBe(false);
      expect(removes(r.calls, 'stale'), r.calls.join('\n')).toBe(false);
      expect(r.calls.find((x) => x.includes('/issues/405/comments'))).toContain("hit GitHub's API limit");
    });

    test('the wait counts on from WAITS (shared cap)', () => {
      const r = runRefresh({ ...env, WAITS: '2' }, [RATE_SPENT, jobs(MODEL_JOBS.coordinator), log, ...BASE]);
      expect(payload(r.output), r.out).toMatchObject({ waits: 3, reason: 'github-api' });
    });

    test(`after ${MAX_WAITS} waits: no wait, it stops for a person naming the limit`, () => {
      const r = runRefresh({ ...env, WAITS: String(MAX_WAITS) }, [RATE_SPENT, jobs(MODEL_JOBS.coordinator), log, ...BASE]);
      expect(r.output, r.out).not.toContain('wait=');
      expect(r.out).toContain(`after ${MAX_WAITS} waits`);
      expect(addsNeedsHuman(r.calls)).toBe(true);
      expect(removes(r.calls, 'in-progress')).toBe(true);
    });

    test('the reading has calls left: it stops as before, the log never fetched', () => {
      const r = runRefresh(env, [RATE_FINE, jobs(MODEL_JOBS.coordinator), log, ...BASE]);
      expect(r.output, r.out).not.toContain('wait=');
      expect(r.calls.some((x) => x.includes('/rate_limit'))).toBe(true);
      expect(r.calls.some((x) => x.includes('/logs'))).toBe(false);
      expect(addsNeedsHuman(r.calls)).toBe(true);
    });

    test('a builder-named job is not the refresh\'s: it stops as before', () => {
      const r = runRefresh(env, [RATE_SPENT, jobs(WORK_JOB), log, ...BASE]);
      expect(r.output, r.out).not.toContain('wait=');
      expect(addsNeedsHuman(r.calls)).toBe(true);
    });
  });
}

test.describe('refresh-apply.ts: what still stops', () => {
  test('a failed run whose log names something else: needs-human', () => {
    const r = runRefresh(FAILED, [RATE_SPENT, jobs(MODEL_JOBS.coordinator), LOG('Error: something else'), ...BASE]);
    expect(r.output, r.out).not.toContain('wait=');
    expect(r.calls.some((x) => x.includes('/actions/jobs/77/logs'))).toBe(true);
    expect(addsNeedsHuman(r.calls)).toBe(true);
  });

  test('a time cap whose log only names the limit (no wait for the reset): the time cap stands', () => {
    const r = runRefresh(TIME_CAP, [RATE_SPENT, jobs(MODEL_JOBS.coordinator), HIT, ...BASE]);
    expect(r.output, r.out).not.toContain('wait=');
    expect(addsNeedsHuman(r.calls)).toBe(true);
    expect(r.calls.find((x) => x.includes('/issues/405/comments'))).toContain('time cap');
  });

  test('a turn cap stops as before, without reading the API limit', () => {
    const r = runRefresh({ CAP: 'turns', RESULT: 'failure', MINUTES: '12' }, [RATE_SPENT, jobs(MODEL_JOBS.coordinator), HIT, ...BASE]);
    expect(r.output, r.out).not.toContain('wait=');
    expect(r.calls.some((x) => x.includes('/rate_limit'))).toBe(false);
    expect(addsNeedsHuman(r.calls)).toBe(true);
  });

  test('a run that succeeded never reads the API limit', () => {
    const r = runRefresh({ RESULT: 'success', MINUTES: '12' }, [RATE_SPENT, jobs(MODEL_JOBS.coordinator), HIT, ...BASE]);
    expect(r.calls.some((x) => x.includes('/rate_limit'))).toBe(false);
  });
});
