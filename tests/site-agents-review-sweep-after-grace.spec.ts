import { test, expect } from '@playwright/test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BOT } from '../.github/agents/engine';
import { RECHECK_MARGIN_MS, SWEEP_GRACE_MINUTES, recheckWait, sweepAction, type SweepAction, type SweepPull } from '../.github/agents/review-rules';
import { GREEN_CHECKS, withCheck } from '../.github/agents/review-fixtures';

// #1030: on 8 Dec six pull requests kept a "didn't run" `Agent review`
// (`Red check`) for about 90 minutes after their CI went green on a re-run.
// The sweep runs on finished CI and Policy runs (#325), but it skips a head
// whose CI finished under SWEEP_GRACE_MINUTES ago, and that head's own CI
// finish is the event that woke it: with no later event, nothing looked again
// until an unrelated run or the unreliable schedule (#265). Now a head skipped
// only for the grace, which would be acted on once the grace ends, makes the
// same sweep wait out the grace and look at it once more. And the two sweeps
// (review-sweep.yml's and review.yml's schedule) share one concurrency group,
// so they never both start a review for one head (#1019 and #1022, 21:36 to
// 21:37).

const NOW = Date.parse('2026-12-08T20:06:00Z');
const GRACE = SWEEP_GRACE_MINUTES * 60_000;
const finished = (msAgo: number) => new Date(NOW - msAgo).toISOString();

/** A head whose CI went green on a re-run, with only a "didn't run" review. */
const stranded = (over: Partial<SweepPull> = {}): SweepPull => ({
  number: 1019,
  author: BOT,
  fork: false,
  ci: { id: 1, status: 'completed', conclusion: 'success', attempt: 2, finishedAt: finished(60_000) },
  reviewed: true,
  didntRun: true,
  running: false,
  checks: GREEN_CHECKS,
  ...over,
});

test.describe('a head skipped for the grace', () => {
  test('says when to look again, when it would be reviewed once the grace ends', () => {
    const a = sweepAction(stranded(), NOW);
    expect(a).toMatchObject({ do: 'skip', why: expect.stringContaining('its own review may still be starting') });
    expect((a as { recheckAt?: number }).recheckAt).toBe(NOW - 60_000 + GRACE);
    // Once the grace has passed, the same head is reviewed.
    expect(sweepAction(stranded(), NOW - 60_000 + GRACE)).toEqual({ do: 'review' });
  });

  test('an unreviewed green head (a dropped workflow_run) gets a time too', () => {
    const a = sweepAction(stranded({ reviewed: false, didntRun: false }), NOW);
    expect((a as { recheckAt?: number }).recheckAt).toBe(NOW - 60_000 + GRACE);
  });

  test('no time when the head would still be skipped after the grace, so the sweep never waits for nothing', () => {
    // A required check still red under a didn't-run review: #454 leaves it after the grace too.
    expect(sweepAction(stranded({ checks: withCheck('URL parity on Preview', 'failure') }), NOW)).not.toHaveProperty('recheckAt');
    // A Policy check that hasn't finished: its own finish wakes the sweep.
    const policyRunning = [...GREEN_CHECKS.filter((c) => c.name !== 'Policy check'), { name: 'Policy check', status: 'in_progress', conclusion: null }];
    expect(sweepAction(stranded({ checks: policyRunning }), NOW)).not.toHaveProperty('recheckAt');
  });

  test("no time for a red first attempt: its one re-run stays the gate's, as before", () => {
    const red = stranded({ reviewed: false, didntRun: false, ci: { id: 1, status: 'completed', conclusion: 'failure', attempt: 1, finishedAt: finished(60_000) } });
    expect(sweepAction(red, NOW)).not.toHaveProperty('recheckAt');
    expect(sweepAction(red, NOW - 60_000 + GRACE)).toEqual({ do: 'retry', run: 1 });
  });

  test('no time for a head with its review in flight: that review is the one to wait for', () => {
    expect(sweepAction(stranded({ running: true }), NOW)).toEqual({ do: 'skip', why: 'a review run is already queued or running' });
  });

  test('skips outside the grace carry no time, as before', () => {
    expect(sweepAction(stranded({ reviewed: true, didntRun: false }), NOW)).not.toHaveProperty('recheckAt');
    expect(sweepAction(stranded({ ci: { id: 1, status: 'in_progress', conclusion: null, attempt: 2 } }), NOW)).not.toHaveProperty('recheckAt');
  });
});

test.describe('recheckWait', () => {
  test('nothing to look at again: no wait', () => {
    expect(recheckWait([{ do: 'review' }, { do: 'skip', why: 'x' }], NOW)).toBeNull();
  });

  test('waits until the last grace ends, plus a small margin', () => {
    const actions: SweepAction[] = [
      { do: 'skip', why: 'x', recheckAt: NOW + 60_000 },
      { do: 'skip', why: 'y', recheckAt: NOW + 120_000 },
    ];
    expect(recheckWait(actions, NOW)).toBe(120_000 + RECHECK_MARGIN_MS);
  });

  test('never longer than the grace and its margin, and never negative', () => {
    expect(recheckWait([{ do: 'skip', why: 'x', recheckAt: NOW + 10 * GRACE }], NOW)).toBe(GRACE + RECHECK_MARGIN_MS);
    expect(recheckWait([{ do: 'skip', why: 'x', recheckAt: NOW - 5_000 }], NOW)).toBe(RECHECK_MARGIN_MS);
  });
});

// ---------------------------------------------------------------------------
// The sweep script, run for real with fetch() stubbed.

interface Call {
  method: string;
  path: string;
  body: unknown;
}

const SHA = 'abcdef1234567890abcdef1234567890abcdef12';
const DISPATCH = '/actions/workflows/review.yml/dispatches';

function sweep(ciFinishedMsAgo: number, opts: { inFlight?: boolean; checks?: typeof GREEN_CHECKS } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'sweep-after-grace-'));
  try {
    const log = join(dir, 'calls.log');
    const summary = join(dir, 'summary.md');
    for (const f of [log, summary]) writeFileSync(f, '');
    const ciFinished = new Date(Date.now() - ciFinishedMsAgo).toISOString();
    const checks = (opts.checks ?? GREEN_CHECKS).map((c) => ({ name: c.name, status: c.status, conclusion: c.conclusion, output: { summary: c.summary ?? '' }, app: { slug: 'chesamel-bot' } }));
    const redCheck = { name: 'Agent review', status: 'completed', conclusion: 'failure', app: { slug: 'chesamel-bot' }, output: { title: 'Red check: URL parity on Preview' } };
    const routes = [
      { match: '/pulls?state=open', body: [{ number: 1019, user: { login: BOT }, head: { sha: SHA, repo: { full_name: 'owner/repo' } } }] },
      { match: '/actions/workflows/review.yml/runs?status=queued', body: { workflow_runs: opts.inFlight ? [{ display_title: 'Agent review: #1019' }] : [] } },
      { match: '/actions/workflows/review.yml/runs', body: { workflow_runs: [] } },
      { match: '/actions/workflows/usage-limit-wait.yml/runs', body: { workflow_runs: [] } },
      { match: '/actions/workflows/ci.yml/runs', body: { workflow_runs: [{ id: 1, status: 'completed', conclusion: 'success', run_attempt: 2, display_title: 'CI', updated_at: ciFinished, created_at: ciFinished }] } },
      { match: '/actions/runs/', body: { id: 2, run_attempt: 1, status: 'completed', updated_at: ciFinished } },
      { match: `/commits/${SHA}/check-runs?check_name=`, body: { check_runs: [redCheck] } },
      { match: `/commits/${SHA}/check-runs`, body: { check_runs: [...checks, redCheck] } },
      { method: 'POST', match: DISPATCH, status: 204 },
    ];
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
  return new Response(status === 204 ? null : JSON.stringify(r.body ?? {}), { status, headers: { 'content-type': 'application/json' } });
};
`,
    );
    const started = Date.now();
    const res = spawnSync(process.execPath, ['--import', pathToFileURL(stub).href, resolve('.github/agents/review-sweep.ts')], {
      env: { PATH: process.env.PATH ?? '', GITHUB_REPOSITORY: 'owner/repo', GITHUB_TOKEN: 'gh-token', GITHUB_STEP_SUMMARY: summary },
      encoding: 'utf8',
      timeout: 60_000,
    });
    const calls = readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l) as Call);
    return { status: res.status, out: `${res.stdout}${res.stderr}`, calls, summary: readFileSync(summary, 'utf8'), took: Date.now() - started };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const dispatches = (calls: Call[]) => calls.filter((c) => c.method === 'POST' && c.path === DISPATCH);

test.describe('the sweep script', () => {
  test('a stranded head inside the grace: the same sweep waits it out, then starts one review', () => {
    // CI finished just under the grace ago, so the wait is about the margin.
    const r = sweep(GRACE - 1_000);
    expect(r.status, r.out).toBe(0);
    expect(dispatches(r.calls), r.out).toEqual([{ method: 'POST', path: DISPATCH, body: { ref: 'main', inputs: { pr: '1019', sweep: 'true' } } }]);
    expect(r.summary).toContain('looking again');
    expect(r.took).toBeGreaterThanOrEqual(1_000);
  });

  test('a head with its own review in flight: no wait, no review', () => {
    const r = sweep(GRACE - 1_000, { inFlight: true });
    expect(r.status, r.out).toBe(0);
    expect(dispatches(r.calls)).toEqual([]);
    expect(r.summary).not.toContain('looking again');
  });

  test('a head still red after the grace: no wait, no review (#454)', () => {
    const r = sweep(GRACE - 1_000, { checks: withCheck('URL parity on Preview', 'failure') });
    expect(r.status, r.out).toBe(0);
    expect(dispatches(r.calls)).toEqual([]);
    expect(r.summary).not.toContain('looking again');
  });

  test('looks again only once: the second look never waits again', () => {
    const script = readFileSync('.github/agents/review-sweep.ts', 'utf8');
    expect(script.match(/recheckWait\(/g)?.length).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// One sweep at a time across both workflows.

const concurrencyGroup = (yml: string) => yml.match(/concurrency:\n\s+group: ([^\n]+)\n/)?.[1];

test.describe('the two sweeps', () => {
  test("review.yml's scheduled sweep job and review-sweep.yml share one concurrency group", () => {
    const events = readFileSync('.github/workflows/review-sweep.yml', 'utf8');
    const review = readFileSync('.github/workflows/review.yml', 'utf8');
    const at = review.indexOf('\n  sweep:\n');
    const block = review.slice(at, at + 1 + review.slice(at + 1).search(/\n {2}[a-z-]+:\n/));
    expect(concurrencyGroup(events)).toBe('review-sweep');
    expect(concurrencyGroup(block)).toBe('review-sweep');
    expect(block).toMatch(/cancel-in-progress: false/);
  });

  test('neither adds a cron: line', () => {
    const events = readFileSync('.github/workflows/review-sweep.yml', 'utf8');
    expect(events).not.toMatch(/cron:/);
  });
});
