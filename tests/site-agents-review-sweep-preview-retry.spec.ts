import { test, expect } from '@playwright/test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BOT } from '../.github/agents/engine';
import { PREVIEW_JOB, PREVIEW_TIMEOUT_STEP } from '../.github/agents/preview-retry';
import { SWEEP_GRACE_MINUTES, sweepAction, type SweepPull } from '../.github/agents/review-rules';
import { GREEN_CHECKS, withCheck } from '../.github/agents/review-fixtures';

// #819 (a follow-up of #791): the review sweep re-ran a red first CI attempt
// (a dropped `workflow_run`) without retrying the Cloudflare deploy. The
// Project Manager's answer (7 Dec 2026): when that attempt's `URL parity on
// Preview` stopped on the marked Preview timeout, the sweep hands it to the
// same Preview retry the gate uses (retry the deploy once, then re-run CI
// once), once per head, with no new secret or permission. The sweep holds no
// Cloudflare token, so it starts review.yml with `sweep: true`, and that run's
// gate hands the attempt to the `preview-retry` job.

const RED_PARITY = withCheck('URL parity on Preview', 'failure');
const FIRST_RED = { id: 11, status: 'completed', conclusion: 'failure', attempt: 1 };

const pull = (over: Partial<SweepPull> = {}): SweepPull => ({
  number: 819,
  author: BOT,
  fork: false,
  ci: FIRST_RED,
  reviewed: false,
  running: false,
  checks: RED_PARITY,
  ...over,
});

// ---------------------------------------------------------------------------
// The rules.

test.describe('which red first attempts go to the Preview retry', () => {
  test('a red first attempt whose Preview wait ran out: retry-preview, naming the CI run', () => {
    expect(sweepAction(pull({ previewTimedOut: true }))).toEqual({ do: 'retry-preview', run: 11 });
  });

  test('any other red first attempt, or one whose jobs were not read, is a plain re-run, as before (Q7)', () => {
    expect(sweepAction(pull({ previewTimedOut: false }))).toEqual({ do: 'retry', run: 11 });
    expect(sweepAction(pull())).toEqual({ do: 'retry', run: 11 });
  });

  test('once per head: a second attempt is never retried again, however it ended', () => {
    expect(sweepAction(pull({ ci: { ...FIRST_RED, attempt: 2 }, previewTimedOut: true }))).toEqual({ do: 'review' });
  });

  test('the skips still come first: reviewed, in flight, not ours, CI unfinished or inside the grace', () => {
    expect(sweepAction(pull({ previewTimedOut: true, running: true })).do).toBe('skip');
    expect(sweepAction(pull({ previewTimedOut: true, reviewed: true })).do).toBe('skip');
    expect(sweepAction(pull({ previewTimedOut: true, author: 'someone-else' })).do).toBe('skip');
    expect(sweepAction(pull({ previewTimedOut: true, fork: true })).do).toBe('skip');
    expect(sweepAction(pull({ previewTimedOut: true, ci: { ...FIRST_RED, status: 'in_progress', conclusion: null } })).do).toBe('skip');
    const now = Date.parse('2026-12-07T10:00:00Z');
    const finishedAt = new Date(now - (SWEEP_GRACE_MINUTES - 1) * 60_000).toISOString();
    expect(sweepAction(pull({ previewTimedOut: true, ci: { ...FIRST_RED, finishedAt } }), now).do).toBe('skip');
  });
});

// ---------------------------------------------------------------------------
// The sweep and the gate, each run for real with fetch() stubbed.

interface Route {
  match: string;
  method?: string;
  status?: number;
  body?: unknown;
}
interface Call {
  method: string;
  path: string;
  body: unknown;
}

function run(script: string, env: Record<string, string>, routes: Route[]) {
  const dir = mkdtempSync(join(tmpdir(), 'sweep-preview-retry-'));
  try {
    const log = join(dir, 'calls.log');
    const summary = join(dir, 'summary.md');
    const output = join(dir, 'output');
    for (const f of [log, summary, output]) writeFileSync(f, '');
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
    const res = spawnSync(process.execPath, ['--import', pathToFileURL(stub).href, resolve(script)], {
      env: { PATH: process.env.PATH ?? '', GITHUB_REPOSITORY: 'owner/repo', GITHUB_TOKEN: 'gh-token', GITHUB_STEP_SUMMARY: summary, GITHUB_OUTPUT: output, ...env },
      encoding: 'utf8',
    });
    const calls = readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l) as Call);
    return { status: res.status, out: `${res.stdout}${res.stderr}`, calls, summary: readFileSync(summary, 'utf8'), output: readFileSync(output, 'utf8') };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const SHA = 'abcdef1234567890abcdef1234567890abcdef12';
const LONG_AGO = '2026-01-01T00:00:00Z';
const TIMED_OUT_JOBS = { jobs: [{ name: PREVIEW_JOB, steps: [{ name: 'Wait for the Cloudflare Preview', conclusion: 'success' }, { name: PREVIEW_TIMEOUT_STEP, conclusion: 'failure' }] }] };
const OTHER_RED_JOBS = { jobs: [{ name: PREVIEW_JOB, steps: [{ name: 'Check URL parity against the Preview', conclusion: 'failure' }, { name: PREVIEW_TIMEOUT_STEP, conclusion: 'skipped' }] }] };
const RERUN = '/actions/runs/11/rerun-failed-jobs';
const DISPATCH = '/actions/workflows/review.yml/dispatches';
const JOBS = '/actions/runs/11/jobs';
const ciRun = (over: Record<string, unknown> = {}) => ({ id: 11, status: 'completed', conclusion: 'failure', run_attempt: 1, display_title: 'CI', updated_at: LONG_AGO, created_at: LONG_AGO, ...over });
const asCheckRuns = (checks: typeof GREEN_CHECKS) => ({ check_runs: checks.map((c) => ({ name: c.name, status: c.status, conclusion: c.conclusion, output: { summary: c.summary ?? '' } })) });

function sweep(jobs: Route['body'] | { status: number }, ci = ciRun(), opts: { inFlight?: boolean } = {}) {
  const jobsRoute: Route = 'status' in (jobs as object) && typeof (jobs as { status: unknown }).status === 'number' ? { match: JOBS, status: (jobs as { status: number }).status, body: {} } : { match: JOBS, body: jobs };
  return run('.github/agents/review-sweep.ts', {}, [
    { match: '/pulls?state=open', body: [{ number: 819, user: { login: BOT }, head: { sha: SHA, repo: { full_name: 'owner/repo' } } }] },
    { match: '/actions/workflows/review.yml/runs?status=queued', body: { workflow_runs: opts.inFlight ? [{ display_title: 'Agent review: #819 swept' }] : [] } },
    { match: '/actions/workflows/review.yml/runs', body: { workflow_runs: [] } },
    { match: '/actions/workflows/usage-limit-wait.yml/runs', body: { workflow_runs: [] } },
    { match: '/actions/workflows/ci.yml/runs', body: { workflow_runs: [ci] } },
    { match: `/commits/${SHA}/check-runs`, body: asCheckRuns(RED_PARITY) },
    jobsRoute,
    { method: 'POST', match: RERUN, status: 201, body: {} },
    { method: 'POST', match: DISPATCH, status: 204 },
  ]);
}

const posts = (calls: Call[]) => calls.filter((c) => c.method === 'POST');

test.describe('the sweep', () => {
  test('a timed-out Preview: starts review.yml with sweep: true, and re-runs nothing itself', () => {
    const r = sweep(TIMED_OUT_JOBS);
    expect(r.status, r.out).toBe(0);
    expect(posts(r.calls)).toEqual([{ method: 'POST', path: DISPATCH, body: { ref: 'main', inputs: { pr: '819', sweep: 'true' } } }]);
    expect(r.summary).toContain("Preview wait ran out on its first attempt (run 11)");
    expect(r.summary).toContain('preview-retry');
  });

  test('any other red, or a jobs list it cannot read: a plain re-run, as before', () => {
    for (const jobs of [OTHER_RED_JOBS, { status: 500 }]) {
      const r = sweep(jobs);
      expect(r.status, r.out).toBe(0);
      expect(posts(r.calls).map((c) => c.path)).toEqual([RERUN]);
    }
  });

  test('the jobs are read only for a red first attempt it would act on', () => {
    // A green run, a run inside the grace, or a review already in flight: no jobs call. (#1063: a red second
    // attempt's jobs are read too, for preview-down, in tests/site-agents-preview-website-only.spec.ts.)
    for (const [ci, inFlight] of [
      [ciRun({ conclusion: 'success' }), false],
      [ciRun({ updated_at: new Date().toISOString() }), false],
      [ciRun(), true],
    ] as const) {
      const r = sweep(TIMED_OUT_JOBS, ci, { inFlight });
      expect(r.status, r.out).toBe(0);
      expect(r.calls.some((c) => c.path.startsWith(JOBS)), JSON.stringify(ci)).toBe(false);
      expect(posts(r.calls).some((c) => c.path === RERUN)).toBe(false);
    }
  });
});

const PULL = { number: 819, state: 'open', body: '', changed_files: 1, labels: [], user: { login: BOT }, head: { sha: SHA, ref: '819-x', repo: { full_name: 'owner/repo' } }, base: { sha: 'b1', ref: 'main' } };

function gate(inputs: Record<string, string>, ci: unknown, jobs: unknown = TIMED_OUT_JOBS) {
  const dir = mkdtempSync(join(tmpdir(), 'sweep-preview-retry-event-'));
  try {
    const event = join(dir, 'event.json');
    writeFileSync(event, JSON.stringify({ inputs }));
    return run('.github/agents/review-gate.ts', { GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_EVENT_PATH: event }, [
      { match: '/pulls/819/files', body: [] },
      { match: '/pulls/819', body: PULL },
      { match: '/actions/workflows/ci.yml/runs', body: { workflow_runs: ci ? [ci] : [] } },
      { match: `/commits/${SHA}/check-runs`, body: asCheckRuns(RED_PARITY) },
      { match: JOBS, body: jobs },
      { method: 'POST', match: RERUN, status: 201, body: {} },
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test.describe('the gate of a run the sweep started', () => {
  test("hands the head's red first attempt to preview-retry when its Preview wait ran out", () => {
    const r = gate({ pr: '819', sweep: 'true' }, ciRun());
    expect(r.status, r.out).toBe(0);
    expect(r.output).toContain('go=retry-preview');
    expect(r.output).toContain('ci_run=11');
    expect(r.output).toContain(`sha=${SHA}`);
    expect(r.output).toContain('pr=819');
    expect(posts(r.calls)).toEqual([]);
  });

  test('re-runs any other red first attempt once, as the workflow_run gate does (Q7)', () => {
    const r = gate({ pr: '819', sweep: 'true' }, ciRun(), OTHER_RED_JOBS);
    expect(r.status, r.out).toBe(0);
    expect(r.output).toContain('go=skip');
    expect(posts(r.calls).map((c) => c.path)).toEqual([RERUN]);
  });

  test('a second attempt, or a CI run it cannot find, goes on to the review rules, as before', () => {
    for (const ci of [ciRun({ run_attempt: 2 }), null]) {
      const r = gate({ pr: '819', sweep: 'true' }, ci);
      expect(r.status, r.out).toBe(0);
      expect(r.output).not.toContain('go=retry-preview');
      // #1063: a red second attempt's jobs are read once, to tell `preview-down` (it never retries).
      expect(r.calls.some((c) => c.path.startsWith(JOBS))).toBe(ci?.run_attempt === 2);
      expect(posts(r.calls)).toEqual([]);
    }
  });

  // #1065: while the head's CI is (re-)running, the check runs still show the last attempt's red, so reading
  // them would post a stray "didn't run" `Red check`. The gate skips; CI's own finish wakes the review.
  test("a head whose CI is still running or re-running: go=skip, reading neither its jobs nor its check runs", () => {
    for (const status of ['in_progress', 'queued', 'waiting', 'requested', 'pending']) {
      for (const run_attempt of [1, 2]) {
        const r = gate({ pr: '819', sweep: 'true' }, ciRun({ status, conclusion: null, run_attempt }));
        expect(r.status, r.out).toBe(0);
        expect(r.output).toContain('go=skip');
        expect(r.output).not.toContain('go=red');
        expect(r.output).not.toContain('reasons=');
        expect(r.calls.some((c) => c.path.startsWith(JOBS))).toBe(false);
        // The #219 "already reviewed?" read (check_name=Agent review) still comes first; the head's own checks aren't read.
        expect(r.calls.filter((c) => c.path.includes('/check-runs')).every((c) => c.path.includes('check_name='))).toBe(true);
        expect(r.calls.some((c) => c.path.includes('/check-runs?filter=latest'))).toBe(false);
        expect(posts(r.calls)).toEqual([]);
        expect(r.summary).toContain('CI is still running on this head');
      }
    }
  });

  test('a review by hand still runs while CI is running: it reads no CI run', () => {
    const r = gate({ pr: '819' }, ciRun({ status: 'in_progress', conclusion: null }));
    expect(r.status, r.out).toBe(0);
    expect(r.output).toContain('go=red');
    expect(r.calls.some((c) => c.path.startsWith('/actions/'))).toBe(false);
  });

  test('a review by hand never retries: it reads no CI run', () => {
    const r = gate({ pr: '819' }, ciRun());
    expect(r.status, r.out).toBe(0);
    expect(r.output).toContain('go=red');
    expect(r.calls.some((c) => c.path.startsWith('/actions/'))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// No new secret or permission: the sweeps stay secret-free, the token stays in preview-retry.

test.describe('the workflows', () => {
  test('neither sweep job holds a secret or an environment, and keeps only its own permissions', () => {
    const events = readFileSync('.github/workflows/review-sweep.yml', 'utf8');
    expect(events).not.toMatch(/secrets\.|environment:/);
    // #1226: issues: read, for chesamel-bot's missing-Preview marks on the pull request.
    expect(events).toMatch(/permissions:\n\s+actions: write[^\n]*\n\s+checks: read\n\s+contents: read\n\s+pull-requests: read\n\s+issues: read[^\n]*\n/);
    const review = readFileSync('.github/workflows/review.yml', 'utf8');
    const at = review.indexOf('\n  sweep:\n');
    const block = review.slice(at, at + 1 + review.slice(at + 1).search(/\n {2}[a-z-]+:\n/));
    expect(block).not.toMatch(/secrets\.|environment:/);
  });
});
