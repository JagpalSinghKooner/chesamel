import { test, expect } from '@playwright/test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parse } from 'yaml';
// Only the pure usage-limit.ts: usage-limit-github.ts loads github.ts, which
// throws with no GITHUB_TOKEN, as in CI's test job, and breaks every shard.
import { MAX_WAITS, MODEL_JOBS, WORK_JOB } from '../.github/agents/usage-limit.ts';

// #569: `Agent review`, Coordinator and Designer runs that fail on GitHub's API
// limit wait through usage-limit-wait.yml with reason github-api, as builder
// Roles do (#435), sharing the 3-wait cap.

/** A stand-in GitHub for a script: routes answered in order of match, every call logged. */
interface Route {
  method?: string;
  match: string;
  status?: number;
  body?: unknown;
}

function runScript(script: string, env: Record<string, string>, routes: Route[]) {
  const dir = mkdtempSync(join(tmpdir(), 'api-limit-model-'));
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

const RESET_SOON = Math.floor(Date.now() / 1000) + 600;
const RATE_SPENT: Route = { match: '/rate_limit', body: { resources: { core: { limit: 5000, remaining: 0, reset: RESET_SOON }, graphql: { limit: 5000, remaining: 4000, reset: RESET_SOON } } } };
const RATE_FINE: Route = { match: '/rate_limit', body: { resources: { core: { limit: 5000, remaining: 3000, reset: RESET_SOON } } } };
const jobs = (name: string): Route => ({ match: '/actions/runs/900/jobs', body: { jobs: [{ id: 76, name: 'Gate' }, { id: 77, name }] } });
const LOG = (text: string): Route => ({ match: '/actions/jobs/77/logs', body: text });
const HIT = LOG('gh: API rate limit exceeded for installation ID 1 (HTTP 403)');
const SHA = 'a'.repeat(40);

const payload = (output: string) => {
  const wait = output.match(/^wait=(.+)$/m)?.[1];
  return wait ? JSON.parse(Buffer.from(wait, 'base64').toString('utf8')) : null;
};

interface Closeout {
  name: string;
  script: string;
  job: string;
  subject: number;
  env: Record<string, string>;
  base: Route[];
  expected: Record<string, unknown>;
}

/** Each close-out, how to run it, and where its stop shows. */
const CLOSEOUTS: Closeout[] = [
  {
    name: 'review.yml verdict',
    script: '.github/agents/verdict.ts',
    job: MODEL_JOBS.review,
    subject: 452,
    env: { GO: 'review', PR_NUMBER: '452', SHA, TICKET: '405', AGENT_PR: 'true', RESULT: 'failure', MINUTES: '12', REASONS: '[]' },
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
    env: { TICKET: '405', MODE: 'split', WAIT: 'success', RESULT: 'failure', MINUTES: '12' },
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
    env: { TICKET: '405', RUN_ID: '900', RESULT: 'failure', MINUTES: '12' },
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

test('each close-out reads its own model job, never the builder one', () => {
  expect(MODEL_JOBS).toEqual({ review: 'Review', coordinator: 'Coordinate', designer: 'Design' });
  expect(WORK_JOB).toBe('Work the ticket');
  // The names the workflows give those jobs.
  const name = (file: string, job: string) => parse(readFileSync(`.github/workflows/${file}`, 'utf8')).jobs[job].name;
  expect(name('review.yml', 'review')).toBe(MODEL_JOBS.review);
  expect(name('role-coordinator.yml', 'work')).toBe(MODEL_JOBS.coordinator);
  expect(name('role-designer.yml', 'work')).toBe(MODEL_JOBS.designer);
});

for (const [file, job] of [['review.yml', 'verdict'], ['role-coordinator.yml', 'apply'], ['role-designer.yml', 'apply']] as const) {
  test(`${file}: the ${job} job's own token reads the model job's log as JOB_TOKEN`, () => {
    const j = parse(readFileSync(`.github/workflows/${file}`, 'utf8')).jobs[job];
    expect(j.permissions.actions).toBe('read');
    const closeout = j.steps.find((s: { id?: string }) => s.id === 'closeout');
    expect(closeout.env.JOB_TOKEN).toBe('${{ github.token }}');
    // The bot's token stays the one it posts with.
    expect(closeout.env.GITHUB_TOKEN).toBe('${{ steps.token.outputs.token }}');
  });
}

for (const c of CLOSEOUTS) {
  test.describe(c.name, () => {
    test('both agree: waits with reason github-api, no needs-human', () => {
      const r = runScript(c.script, c.env, [RATE_SPENT, jobs(c.job), HIT, ...c.base]);
      expect(r.status, r.out).toBe(0);
      expect(payload(r.output), r.out).toMatchObject({ ...c.expected, waits: 1, reason: 'github-api', run_id: 900 });
      expect(r.calls.some((x) => x.includes('/labels') && x.includes('needs-human'))).toBe(false);
      expect(r.calls.some((x) => x.startsWith('POST') && x.includes('/check-runs'))).toBe(false);
      expect(r.calls.find((x) => x.includes(`/issues/${c.subject}/comments`))).toContain("hit GitHub's API limit");
    });

    test('the second wait counts on from WAITS (shared cap)', () => {
      const r = runScript(c.script, { ...c.env, WAITS: '1' }, [RATE_SPENT, jobs(c.job), HIT, ...c.base]);
      expect(payload(r.output), r.out).toMatchObject({ waits: 2, reason: 'github-api' });
    });

    test('the log does not name the limit: no wait', () => {
      const r = runScript(c.script, c.env, [RATE_SPENT, jobs(c.job), LOG('Error: something else'), ...c.base]);
      expect(r.output, r.out).not.toContain('wait=');
      expect(r.calls.some((x) => x.includes('/actions/jobs/77/logs'))).toBe(true);
    });

    test('the reading does not agree: no wait, and the log is never fetched', () => {
      const r = runScript(c.script, c.env, [RATE_FINE, jobs(c.job), HIT, ...c.base]);
      expect(r.output, r.out).not.toContain('wait=');
      expect(r.calls.some((x) => x.includes('/rate_limit'))).toBe(true);
      expect(r.calls.some((x) => x.includes('/logs'))).toBe(false);
    });

    test('a builder-named job is not this close-out\'s: no wait', () => {
      const r = runScript(c.script, c.env, [RATE_SPENT, jobs(WORK_JOB), HIT, ...c.base]);
      expect(r.output, r.out).not.toContain('wait=');
    });

    test(`after ${MAX_WAITS} waits: no wait, it stops for a person`, () => {
      const r = runScript(c.script, { ...c.env, WAITS: String(MAX_WAITS) }, [RATE_SPENT, jobs(c.job), HIT, ...c.base]);
      expect(r.output, r.out).not.toContain('wait=');
      expect(r.out).toContain(`after ${MAX_WAITS} waits`);
    });

    test('a run that succeeded never reads the API limit', () => {
      const r = runScript(c.script, { ...c.env, RESULT: 'success' }, [RATE_SPENT, jobs(c.job), HIT, ...c.base]);
      expect(r.calls.some((x) => x.includes('/rate_limit'))).toBe(false);
    });

    // #739: a time cap now reads the API limit too, but waits only when the log
    // shows github.ts waiting for the reset (tests/site-agents-api-limit-time-cap.spec.ts).
    test('a time cap whose log only names the limit stops as before', () => {
      const r = runScript(c.script, { ...c.env, MINUTES: '30' }, [RATE_SPENT, jobs(c.job), HIT, ...c.base]);
      expect(r.output, r.out).not.toContain('wait=');
    });
  });
}
