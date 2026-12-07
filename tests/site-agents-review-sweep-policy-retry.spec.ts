import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { BOT, PROJECT_MANAGER } from '../.github/agents/engine';
import { APPROVAL_ONLY_MARKER, SWEEP_GRACE_MINUTES, policyRecheckedSince, stalePolicyAction, sweepAction, type CheckRun, type SweepPull } from '../.github/agents/review-rules';
import { GREEN_CHECKS } from '../.github/agents/review-fixtures';

// #805: review.yml's "Re-run the Policy check" job starts the Policy check
// again after every verdict, so it reads a green `Agent review` and clears its
// waits (#430). When that start fails fast on the job token, or the verdict job
// fails after posting, nothing re-ran it. The review sweep now does, once per
// head, by `workflow_dispatch` on policy.yml.

const REVIEWED_AT = '2026-12-07T10:00:00Z';
const POLICY_AT = '2026-12-07T09:55:00Z';
const LATER = Date.parse(REVIEWED_AT) + (SWEEP_GRACE_MINUTES + 1) * 60_000;

const policy = (conclusion: string, completedAt: string | null = POLICY_AT, status = 'completed'): CheckRun[] => [
  ...GREEN_CHECKS.filter((c) => c.name !== 'Policy check'),
  { name: 'Policy check', status, conclusion, summary: `${APPROVAL_ONLY_MARKER} awaits-review`, completedAt },
];

/** A reviewed head (green `Agent review`) whose approval-only `Policy check` finished before the review. */
const stale = (over: Partial<SweepPull> = {}): SweepPull => ({
  number: 805,
  author: BOT,
  fork: false,
  ci: { id: 1, status: 'completed', conclusion: 'success', attempt: 1, finishedAt: '2026-12-07T09:50:00Z' },
  reviewed: true,
  running: false,
  checks: policy('failure'),
  review: { conclusion: 'success', completedAt: REVIEWED_AT },
  ...over,
});

test.describe('which heads get their Policy check started again', () => {
  test('a Policy check older than the green review, not green: start it again, naming the review finish', () => {
    expect(sweepAction(stale(), LATER)).toEqual({ do: 'recheck-policy', since: REVIEWED_AT });
    expect(sweepAction(stale({ author: PROJECT_MANAGER }), LATER)).toEqual({ do: 'recheck-policy', since: REVIEWED_AT });
  });

  test('a Policy check that finished after the review (it read it): skipped as reviewed', () => {
    for (const at of [REVIEWED_AT, '2026-12-07T10:01:00Z']) {
      expect(sweepAction(stale({ checks: policy('failure', at) }), LATER)).toMatchObject({ do: 'skip', why: expect.stringContaining('already has `Agent review`') });
    }
  });

  test('a green Policy check is never started again', () => {
    expect(sweepAction(stale({ checks: policy('success') }), LATER)).toMatchObject({ do: 'skip', why: expect.stringContaining('already has `Agent review`') });
  });

  test('a Policy check still running, or with no finish time, is left alone', () => {
    expect(stalePolicyAction(stale({ checks: policy('', null, 'in_progress') }), LATER)).toBeNull();
    expect(stalePolicyAction(stale({ checks: policy('failure', null) }), LATER)).toBeNull();
    expect(stalePolicyAction(stale({ checks: GREEN_CHECKS.filter((c) => c.name !== 'Policy check') }), LATER)).toBeNull();
  });

  test('a review that is not green (sent back, blocked) or has no finish time: nothing to re-check', () => {
    for (const conclusion of ['failure', 'neutral', null]) {
      expect(stalePolicyAction(stale({ review: { conclusion, completedAt: REVIEWED_AT } }), LATER)).toBeNull();
    }
    expect(stalePolicyAction(stale({ review: { conclusion: 'success', completedAt: null } }), LATER)).toBeNull();
    expect(stalePolicyAction(stale({ review: null }), LATER)).toBeNull();
  });

  test('within the grace after the review, the verdict\'s own re-run may still be starting: skipped', () => {
    const soon = Date.parse(REVIEWED_AT) + (SWEEP_GRACE_MINUTES - 1) * 60_000;
    expect(sweepAction(stale(), soon)).toMatchObject({ do: 'skip', why: expect.stringContaining(`${SWEEP_GRACE_MINUTES} minutes`) });
  });

  test('a review run queued or running (it re-runs the Policy check itself): skipped', () => {
    expect(sweepAction(stale({ running: true }), LATER)).toMatchObject({ do: 'skip', why: expect.stringContaining('already queued or running') });
  });

  test('someone else\'s pull request or a fork: skipped as before', () => {
    expect(sweepAction(stale({ author: 'someone-else' }), LATER).do).toBe('skip');
    expect(sweepAction(stale({ fork: true }), LATER).do).toBe('skip');
  });

  test('a head whose only review didn\'t run is not this case: it goes on to the #454 rules', () => {
    expect(sweepAction(stale({ didntRun: true, checks: GREEN_CHECKS }), LATER)).toEqual({ do: 'review' });
  });
});

test.describe('once per head', () => {
  const run = (display_title: string, created_at: string) => ({ display_title, created_at });

  test('a Policy run for the pull request started at or after the review counts, whatever its status', () => {
    expect(policyRecheckedSince([run('Policy: #805', REVIEWED_AT)], 805, REVIEWED_AT)).toBe(true);
    expect(policyRecheckedSince([run('Policy: #805', '2026-12-07T10:20:00Z')], 805, REVIEWED_AT)).toBe(true);
  });

  test('an older run, or another pull request\'s, does not', () => {
    expect(policyRecheckedSince([], 805, REVIEWED_AT)).toBe(false);
    expect(policyRecheckedSince([run('Policy: #805', POLICY_AT)], 805, REVIEWED_AT)).toBe(false);
    expect(policyRecheckedSince([run('Policy: #8050', REVIEWED_AT), run('Policy: #80', REVIEWED_AT)], 805, REVIEWED_AT)).toBe(false);
  });
});

test.describe('the sweep script', () => {
  const script = readFileSync('.github/agents/review-sweep.ts', 'utf8');

  test('starts policy.yml on main by workflow_dispatch with the pull request number, as review.yml\'s policy job does', () => {
    expect(script).toContain("const POLICY = 'policy.yml'");
    expect(script).toMatch(/post\(`\/actions\/workflows\/\$\{POLICY\}\/dispatches`, \{ ref: 'main', inputs: \{ pr: String\(pr\.number\) \} \}\)/);
    expect(readFileSync('.github/workflows/review.yml', 'utf8')).toContain('gh workflow run policy.yml --repo "$GITHUB_REPOSITORY" --ref main -f pr="$PR"');
  });

  test('checks for a Policy run started since the review before it starts one', () => {
    const at = script.indexOf("action.do === 'recheck-policy'");
    expect(at).toBeGreaterThan(-1);
    const branch = script.slice(at, script.indexOf('} else {', at + 1));
    expect(branch.indexOf('policyRechecked(')).toBeGreaterThan(-1);
    expect(branch.indexOf('policyRechecked(')).toBeLessThan(branch.indexOf('dispatches'));
    expect(script).toContain('event=workflow_dispatch&created=');
  });

  test('needs no new permission: both sweep jobs already hold actions: write', () => {
    for (const file of ['.github/workflows/review-sweep.yml', '.github/workflows/review.yml']) {
      const yml = readFileSync(file, 'utf8');
      const job = yml.slice(yml.indexOf('\n  sweep:\n'));
      expect(job.slice(0, job.indexOf('steps:'))).toMatch(/actions: write/);
    }
  });
});
