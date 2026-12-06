import { test, expect } from '@playwright/test';
import {
  AWAITS_REVIEW_MARKER,
  awaitsApproval,
  checkState,
  inFlight,
  needsYou,
  type CheckRun,
} from '../.github/agents/status-rules.ts';
import { AWAITS_REVIEW_MARKER as POLICY_AWAITS_REVIEW_MARKER, report, type PolicyResult } from '../.github/policy/policy.ts';

// #442: a `Policy check` that only waits for a green `Agent review` (#430)
// needs nothing from the Project Manager, so the status issue lists it under
// In flight as "⏸ waiting for review", never under Needs you.

const waiting = (rule: 'risky-path' | 'awaits-review' | 'production-red'): PolicyResult => ({
  conclusion: 'failure',
  failures: [{ rule, message: 'waits' }] as PolicyResult['failures'],
  riskyFiles: [],
  outOfScope: [],
  approved: false,
  reviewCleared: false,
  approvalOnly: true,
});
const policyRun = (summary: string): CheckRun => ({
  id: 1,
  name: 'Policy check',
  status: 'completed',
  conclusion: 'failure',
  output: { summary },
});

test.describe('Status issue: a Policy check waiting only for a green Agent review (#442)', () => {
  test('the marker is the Policy check\'s own', () => {
    expect(AWAITS_REVIEW_MARKER).toBe(POLICY_AWAITS_REVIEW_MARKER);
  });

  test('awaits-review is not an approval, so it is not listed under Needs you', () => {
    const runs = [policyRun(report(waiting('awaits-review')).summary)];
    expect(checkState(runs, 'Policy check')).toBe('⏸ waiting for review');
    expect(awaitsApproval(runs)).toBe(false);
  });

  test('a risky-path wait still asks for the Project Manager\'s approval', () => {
    const runs = [policyRun(report(waiting('risky-path')).summary)];
    expect(checkState(runs, 'Policy check')).toBe('⏸ approval');
    expect(awaitsApproval(runs)).toBe(true);
  });

  test('a production-red hold still reads as approval only, as before', () => {
    const runs = [policyRun(report(waiting('production-red')).summary)];
    expect(checkState(runs, 'Policy check')).toBe('⏸ approval');
  });

  test('In flight shows the pull request as waiting for review; Needs you stays empty', () => {
    const runs = [policyRun(report(waiting('awaits-review')).summary)];
    const line = inFlight([{ number: 442, title: 'Status fix', pr: { number: 500, checks: runs, rounds: 0 } }]);
    expect(line).toContain('#442 Status fix: pull request #500');
    expect(line).toContain('Policy ⏸ waiting for review');
    expect(needsYou([])).toContain('Nothing is waiting on you.');
  });
});
