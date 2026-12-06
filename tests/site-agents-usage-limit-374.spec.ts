import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { newerRunsPath, waitFailedComment, type WaitPayload } from '../.github/agents/usage-limit';

// #374, two notes from `Agent review` of #353 (#322):
// 1. a failed wait on a review says to run the Agent review workflow, since
//    taking `needs-human` off a pull request restarts nothing;
// 2. the newer-run check reads only runs created since the waiting run was,
//    so a busy review.yml can't push a newer run past the first 100.

const HEAD = 'a'.repeat(40);
const review: WaitPayload = { workflow: 'review.yml', subject: 305, mode: 'review', head: HEAD, waits: 1, until: '2026-12-05T22:40:00Z', run_id: 47000000001 };
const role: WaitPayload = { workflow: 'role-developer.yml', subject: 229, mode: 'fix', waits: 1, until: '2026-12-05T22:40:00Z', run_id: 47000000002 };

test.describe('a failed wait names the restart that works (#374 decision 1)', () => {
  test('a review: run the Agent review workflow with the pull request number, linked; no needs-human advice', () => {
    const c = waitFailedComment({ pm: 'JagpalSinghKooner', p: review, run: 'https://run', repo: 'o/r' });
    expect(c).toContain('the `Agent review` of pull request #305');
    expect(c).toContain('Start it by hand: run the Agent review workflow (https://github.com/o/r/actions/workflows/review.yml) with pull request number 305.');
    expect(c).not.toContain('take `needs-human` off');
  });

  test("a Role ticket keeps today's wording", () => {
    const c = waitFailedComment({ pm: 'JagpalSinghKooner', p: role, run: 'https://run', repo: 'o/r' });
    expect(c).toContain('Start it by hand, or take `needs-human` off to restart it.');
    expect(c).not.toContain('actions/workflows/review.yml');
  });
});

test.describe('the newer-run check reads only runs created since the waiting run (#374 decision 2)', () => {
  test('the path carries the created filter', () => {
    expect(newerRunsPath('review.yml', '2026-12-05T17:00:00Z')).toBe('/actions/workflows/review.yml/runs?created=%3E%3D2026-12-05T17%3A00%3A00Z&per_page=100');
  });

  const FAKE_FETCH = `data:text/javascript,${encodeURIComponent(`
const routes = JSON.parse(process.env.MOCK_ROUTES || '{}');
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  const method = init.method || 'GET';
  const path = u.pathname.replace(/^\\/repos\\/o\\/r/, '');
  console.log('CALL ' + JSON.stringify({ method, path, search: u.search, body: init.body ? JSON.parse(init.body) : null }));
  const key = method + ' ' + path;
  const body = key in routes ? routes[key] : method === 'GET' ? [] : {};
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
};
`)}`;
  type Call = { method: string; path: string; search: string; body: unknown };
  function retry(p: WaitPayload, routes: Record<string, unknown>): Call[] {
    const r = spawnSync(process.execPath, ['--import', FAKE_FETCH, '.github/agents/usage-limit-retry.ts'], {
      env: { PATH: process.env.PATH ?? '', GITHUB_REPOSITORY: 'o/r', GITHUB_TOKEN: 't', STEP: 'retry', PAYLOAD: JSON.stringify(p), MOCK_ROUTES: JSON.stringify(routes) },
      encoding: 'utf8',
    });
    expect(r.status, r.stderr).toBe(0);
    return r.stdout.split('\n').filter((l) => l.startsWith('CALL ')).map((l) => JSON.parse(l.slice(5)));
  }

  test('the retry step reads the waiting run, then lists runs created since it', () => {
    const calls = retry(review, {
      [`GET /actions/runs/${review.run_id}`]: { id: review.run_id, created_at: '2026-12-05T17:00:00Z' },
      'GET /actions/workflows/review.yml/runs': { workflow_runs: [] },
      'GET /pulls/305': { state: 'open', head: { sha: HEAD }, labels: [] },
      [`GET /commits/${HEAD}/check-runs`]: { check_runs: [] },
    });
    const list = calls.find((c) => c.path === '/actions/workflows/review.yml/runs')!;
    expect(new URLSearchParams(list.search).get('created')).toBe('>=2026-12-05T17:00:00Z');
    expect(calls.some((c) => c.method === 'POST' && c.path === '/actions/workflows/review.yml/dispatches')).toBe(true);
  });

  test('a newer review of the same pull request among those runs still skips the retry', () => {
    const calls = retry(review, {
      [`GET /actions/runs/${review.run_id}`]: { id: review.run_id, created_at: '2026-12-05T17:00:00Z' },
      'GET /actions/workflows/review.yml/runs': { workflow_runs: [{ id: review.run_id + 5, display_title: 'Agent review: #305' }] },
      'GET /pulls/305': { state: 'open', head: { sha: HEAD }, labels: [] },
      [`GET /commits/${HEAD}/check-runs`]: { check_runs: [] },
    });
    expect(calls.some((c) => c.method === 'POST' && c.path.endsWith('/dispatches'))).toBe(false);
  });
});
