import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { BOT } from '../.github/agents/engine';
import { SWEEP_GRACE_MINUTES, sweepAction, type SweepPull } from '../.github/agents/review-rules';
import { GREEN_CHECKS } from '../.github/agents/review-fixtures';

// The sweep on events (#325): GitHub's `schedule` drops most runs (one sweep in
// about 90 slots on 3 to 4 Dec, #265), so review-sweep.yml also sweeps on every
// finished CI and Policy run. Those are later events than the one a dropped
// review missed, so a drop of that event doesn't drop the sweep too. It swept on
// every label change too until #576 cut that, to spend less of the Actions job
// token's 1,000 calls an hour.

const NOW = Date.parse('2026-12-04T19:30:00Z');
const finished = (minutesAgo: number) => new Date(NOW - minutesAgo * 60_000).toISOString();
const missed = (over: Partial<SweepPull> = {}): SweepPull => ({
  number: 200,
  author: BOT,
  fork: false,
  ci: { id: 46930266244, status: 'completed', conclusion: 'success', attempt: 1, finishedAt: finished(30) },
  reviewed: false,
  running: false,
  checks: GREEN_CHECKS,
  ...over,
});

test.describe('the grace period', () => {
  test('CI finished under the grace period ago: skipped, its own review may still be starting', () => {
    const p = missed({ ci: { ...missed().ci!, finishedAt: finished(SWEEP_GRACE_MINUTES - 1) } });
    expect(sweepAction(p, NOW)).toMatchObject({ do: 'skip', why: expect.stringContaining('its own review may still be starting') });
  });

  test('a red first attempt inside the grace period is left to the gate too, not re-run twice', () => {
    const p = missed({ ci: { ...missed().ci!, conclusion: 'failure', finishedAt: finished(1) } });
    expect(sweepAction(p, NOW)).toMatchObject({ do: 'skip' });
  });

  test('CI finished at least the grace period ago: reviewed as before', () => {
    expect(SWEEP_GRACE_MINUTES).toBe(10);
    const p = missed({ ci: { ...missed().ci!, finishedAt: finished(SWEEP_GRACE_MINUTES) } });
    expect(sweepAction(p, NOW)).toEqual({ do: 'review' });
  });

  test('the script passes the CI run\'s finish time', () => {
    const script = readFileSync('.github/agents/review-sweep.ts', 'utf8');
    expect(script).toContain('finishedAt: ci.updated_at');
  });
});

test.describe('review-sweep.yml', () => {
  const yml = readFileSync('.github/workflows/review-sweep.yml', 'utf8');

  test('runs on every finished CI run, never a pull_request_target', () => {
    // #371: and on every finished Policy run, so a re-run of a Policy check that couldn't run wakes the review.
    expect(yml).toMatch(/workflow_run:\n(\s+#.*\n)*\s+workflows: \[CI, Policy\]\n\s+types: \[completed\]/);
    const on = yml.slice(yml.indexOf('\non:\n'), yml.indexOf('\npermissions:'));
    expect(on).not.toContain('pull_request_target');
    expect(on).not.toContain('schedule:');
  });

  test('no longer runs on label changes, which spent the Actions job token (#576)', () => {
    const on = yml.slice(yml.indexOf('\non:\n'), yml.indexOf('\npermissions:'));
    expect(on).not.toMatch(/^\s+issues:/m);
    expect(on).not.toContain('labeled');
  });

  test('holds no secret, checks out only main, and only starts or re-runs workflows', () => {
    expect(yml).not.toMatch(/secrets\.|environment:|create-github-app-token/);
    expect(yml).toMatch(/^permissions: \{\}$/m);
    expect(yml).toContain('GITHUB_TOKEN: ${{ github.token }}');
    expect(yml).toMatch(/ref: main\n\s+persist-credentials: false\n\s+sparse-checkout: \.github\/agents/);
    expect(yml).toContain('actions: write');
    expect(yml).not.toMatch(/(checks|contents|pull-requests|issues): write/);
    expect(yml).toContain('node .github/agents/review-sweep.ts');
  });

  test('one sweep at a time; a newer one replaces a waiting one', () => {
    expect(yml).toMatch(/concurrency:\n\s+group: review-sweep\n\s+cancel-in-progress: false/);
  });

  test("its run titles never look like a review run's, so the sweep never counts itself as in flight", () => {
    expect(yml).toMatch(/^name: Review sweep$/m);
  });
});
