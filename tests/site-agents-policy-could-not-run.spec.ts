import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { DELAYS_MS, TRIES, withRetry } from '../.github/policy/retry';
import { COULD_NOT_RUN_MARKER as POLICY_MARKER, couldNotRunSummary } from '../.github/policy/policy';
import { COULD_NOT_RUN_MARKER, POLICY_CHECK, SWEEP_GRACE_MINUTES, couldNotRunPolicy, policyAction, policyRunId, redReasons, sweepAction, unreadablePolicyRun, type CheckRun, type SweepPull } from '../.github/agents/review-rules';

// #371: on #353's head 81bb31c the policy job's `GET /actions/runs/…/jobs`
// answered 502, the check said "could not run", and the gate posted
// `Agent review: red check` without reviewing (hiccup
// 2026-12-04-322-policy-502-red-review.md). Settled on #371:
// 1. the policy job retries each GitHub call that answers 5xx, 3 tries with backoff;
// 2. a check that still can't run carries a marker and its run's id, and the
//    gate or the sweep re-runs that Policy run once (run_attempt 1), posting no
//    `Agent review` meanwhile; never a counted fix round;
// 3. review-sweep.yml also runs when a Policy run completes, and reviews the head then.

const res = (status: number) => new Response(status === 200 ? '{}' : 'Server Error', { status });

test.describe('1. the policy job retries a 5xx', () => {
  function calls(statuses: (number | Error)[]) {
    const sleeps: number[] = [];
    let n = 0;
    const call = async () => {
      const s = statuses[Math.min(n++, statuses.length - 1)];
      if (s instanceof Error) throw s;
      return res(s);
    };
    return { call, sleeps, count: () => n, sleep: async (ms: number) => void sleeps.push(ms), log: () => {} };
  }

  test('3 tries with backoff: 502, 502, then 200 succeeds', async () => {
    const c = calls([502, 502, 200]);
    expect((await withRetry(c.call, c)).status).toBe(200);
    expect(c.count()).toBe(3);
    expect(c.sleeps).toEqual([...DELAYS_MS]);
    expect(TRIES).toBe(3);
  });

  test('still 5xx after 3 tries: the last answer comes back, so the caller reports it', async () => {
    const c = calls([502, 503, 500]);
    expect((await withRetry(c.call, c)).status).toBe(500);
    expect(c.count()).toBe(3);
  });

  test('a 404 or a 403 comes back at once, never retried', async () => {
    for (const status of [404, 403, 422]) {
      const c = calls([status, 200]);
      expect((await withRetry(c.call, c)).status).toBe(status);
      expect(c.count()).toBe(1);
    }
  });

  test('a dropped connection is retried too; three in a row throw', async () => {
    const ok = calls([new TypeError('fetch failed'), 200]);
    expect((await withRetry(ok.call, ok)).status).toBe(200);
    const bad = calls([new TypeError('fetch failed')]);
    await expect(withRetry(bad.call, bad)).rejects.toThrow('fetch failed');
    expect(bad.count()).toBe(3);
  });

  test("run.ts sends both of its GitHub calls through withRetry, and every check names its run", () => {
    const src = readFileSync('.github/policy/run.ts', 'utf8');
    expect(src.match(/await withRetry\(\(\) => fetch(WithLimit)?\(/g)).toHaveLength(2); // #435: fetchWithLimit inside the retry
    expect(src).not.toMatch(/= await fetch\(/);
    expect(src).toContain("summary: couldNotRunSummary(String(err)) }, runId)");
    expect(src).toContain('await postCheck(headSha, result.conclusion, output, runId);');
    expect(src).toContain('external_id: externalId');
    expect(src).toContain("const runId = process.env.GITHUB_RUN_ID ?? '';");
  });
});

test.describe('2. a check that still could not run is re-run once, never counted', () => {
  test('the marker, the same in policy.ts and review-rules.ts, opens the summary', () => {
    expect(POLICY_MARKER).toBe(COULD_NOT_RUN_MARKER);
    expect(couldNotRunSummary('Error: GET …/jobs: 502')).toBe(`${COULD_NOT_RUN_MARKER}\nError: GET …/jobs: 502`);
  });

  const CI_GREEN: CheckRun[] = ['Build and test', 'URL parity on Preview', 'Cloudflare Pages'].map((name) => ({ name, status: 'completed', conclusion: 'success' }));
  const couldNot = (id = '47425862887'): CheckRun => ({ name: POLICY_CHECK, status: 'completed', conclusion: 'failure', summary: couldNotRunSummary('Error: 502'), externalId: id });
  const approvalOnly: CheckRun = { name: POLICY_CHECK, status: 'completed', conclusion: 'failure', summary: '<!-- policy-check: approval-only -->\nWaiting', externalId: '47425862887' };

  test('couldNotRunPolicy and policyRunId read the marked check and its run', () => {
    expect(couldNotRunPolicy([...CI_GREEN, couldNot()])?.name).toBe(POLICY_CHECK);
    expect(couldNotRunPolicy([...CI_GREEN, approvalOnly])).toBeNull();
    expect(couldNotRunPolicy([...CI_GREEN, { ...couldNot(), conclusion: 'success' }])).toBeNull();
    expect(policyRunId(couldNot())).toBe(47425862887);
    expect(policyRunId({ ...couldNot(), externalId: null })).toBeNull();
  });

  test('first attempt: re-run it; still running: wait; a later attempt that still could not run: counts red', () => {
    const checks = [...CI_GREEN, couldNot()];
    expect(policyAction(checks, { id: 47425862887, attempt: 1, status: 'completed' })).toEqual({ do: 'retry-policy', run: 47425862887 });
    expect(policyAction(checks, { id: 47425862887, attempt: 2, status: 'in_progress' })).toMatchObject({ do: 'wait-policy' });
    expect(policyAction(checks, { id: 47425862887, attempt: 2, status: 'completed' })).toBeNull();
    expect(redReasons(checks)).toEqual(['`Policy check` is failure']);
  });

  test("a Policy run GitHub won't answer for waits, never counts red (#451 review note)", () => {
    expect(policyAction([...CI_GREEN, couldNot()], unreadablePolicyRun(47425862887))).toMatchObject({ do: 'wait-policy' });
    expect(sweepAction(pull({ policyRun: unreadablePolicyRun(47425862887) }), NOW)).toMatchObject({ do: 'skip' });
    expect(readFileSync('.github/agents/review-gate.ts', 'utf8')).toContain(': unreadablePolicyRun(policyId));');
  });

  test("no run, another run's id, or a check that isn't could-not-run: nothing special, as before", () => {
    expect(policyAction([...CI_GREEN, couldNot()], null)).toBeNull();
    expect(policyAction([...CI_GREEN, couldNot()], { id: 1, attempt: 1, status: 'completed' })).toBeNull();
    expect(policyAction([...CI_GREEN, approvalOnly], { id: 47425862887, attempt: 1, status: 'completed' })).toBeNull();
  });

  const NOW = Date.parse('2026-12-05T22:30:00Z');
  const pull = (o: Partial<SweepPull>): SweepPull => ({
    number: 353,
    author: 'chesamel-bot[bot]',
    fork: false,
    ci: { id: 9, status: 'completed', conclusion: 'success', attempt: 1, finishedAt: '2026-12-05T22:00:00Z' },
    reviewed: false,
    running: false,
    checks: [...CI_GREEN, couldNot()],
    policyRun: { id: 47425862887, attempt: 1, status: 'completed' },
    ...o,
  });

  test('the sweep: re-runs it once, waits while the re-run runs, never reviews into it', () => {
    expect(sweepAction(pull({}), NOW)).toEqual({ do: 'retry-policy', run: 47425862887 });
    expect(sweepAction(pull({ policyRun: { id: 47425862887, attempt: 2, status: 'in_progress' } }), NOW)).toMatchObject({ do: 'skip' });
  });

  test('3. the re-run finished (approval only now): the sweep reviews, even inside the CI grace', () => {
    const fresh = new Date(NOW - 2 * 60_000).toISOString();
    expect(SWEEP_GRACE_MINUTES).toBe(10);
    const after = pull({ ci: { id: 9, status: 'completed', conclusion: 'success', attempt: 1, finishedAt: fresh }, checks: [...CI_GREEN, approvalOnly], policyRun: { id: 47425862887, attempt: 2, status: 'completed', updatedAt: new Date(NOW - 60_000).toISOString() } });
    expect(sweepAction(after, NOW)).toEqual({ do: 'review' });
    // A CI run that finished after the Policy re-run (a Q7 re-run, say) keeps its grace (#451 review note).
    expect(sweepAction({ ...after, policyRun: { ...after.policyRun!, updatedAt: new Date(NOW - 5 * 60_000).toISOString() } }, NOW)).toMatchObject({ do: 'skip' });
    // Not re-run: the grace still holds, so CI's own review isn't raced.
    expect(sweepAction({ ...after, policyRun: { id: 47425862887, attempt: 1, status: 'completed' } }, NOW)).toMatchObject({ do: 'skip' });
  });

  test('the gate re-runs it once and posts nothing; by hand it still reviews', () => {
    const gate = readFileSync('.github/agents/review-gate.ts', 'utf8');
    expect(gate).toContain("if (policyId && (!manual || String(event.inputs?.sweep) === 'true')) {");
    expect(gate).toContain('await post(`/actions/runs/${action.run}/rerun-failed-jobs`, {});');
    // It returns before `out.go` is set, so no `Agent review` and no fix round.
    const at = gate.indexOf('#371');
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(gate.indexOf("out.go = 'red'"));
    const sweep = readFileSync('.github/agents/review-sweep.ts', 'utf8');
    expect(sweep).toContain("action.do === 'retry-policy'");
  });

  test('review-sweep.yml wakes on a finished Policy run, with no new permission', () => {
    const yml = readFileSync('.github/workflows/review-sweep.yml', 'utf8');
    expect(yml).toMatch(/workflows: \[CI, Policy\]/);
    expect(yml).toContain('actions: write');
    expect(readFileSync('.github/workflows/policy.yml', 'utf8')).toMatch(/^name: Policy$/m);
  });
});
