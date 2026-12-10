import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { BOT, PROJECT_MANAGER } from '../.github/agents/engine';
import { SWEEP_CRON, reviewRunPull, sweepAction, type SweepPull } from '../.github/agents/review-rules';
import { GREEN_CHECKS, withCheck } from '../.github/agents/review-fixtures';

// The review sweep (#219): every 15 minutes, review.yml starts the review a
// dropped `workflow_run` missed. Its rules on fixtures, and the workflow's.

const yml = readFileSync('.github/workflows/review.yml', 'utf8');
const job = (name: string) => {
  const at = yml.indexOf(`\n  ${name}:\n`);
  expect(at, `review.yml has a ${name} job`).toBeGreaterThan(-1);
  const next = yml.slice(at + 1).search(/\n {2}[a-z-]+:\n/);
  return next < 0 ? yml.slice(at) : yml.slice(at, at + 1 + next);
};

/** A green, finished, unreviewed pull request by chesamel-bot: the case the sweep exists for. */
const missed = (over: Partial<SweepPull> = {}): SweepPull => ({
  number: 200,
  author: BOT,
  fork: false,
  ci: { id: 46930266244, status: 'completed', conclusion: 'success', attempt: 1 },
  reviewed: false,
  running: false,
  checks: GREEN_CHECKS,
  ...over,
});

test.describe('which pull requests the sweep reviews', () => {
  test('green CI and no Agent review: review, for the Project Manager and chesamel-bot alike', () => {
    expect(sweepAction(missed())).toEqual({ do: 'review' });
    expect(sweepAction(missed({ author: PROJECT_MANAGER }))).toEqual({ do: 'review' });
  });

  test('a head that already has Agent review is skipped', () => {
    expect(sweepAction(missed({ reviewed: true }))).toMatchObject({ do: 'skip', why: expect.stringContaining('Agent review') });
  });

  test('a review queued or running for the pull request is skipped', () => {
    expect(sweepAction(missed({ running: true }))).toMatchObject({ do: 'skip', why: expect.stringContaining('running') });
  });

  test('anyone but the Project Manager or chesamel-bot is skipped (Q1)', () => {
    for (const author of ['someone-else', 'dependabot[bot]', 'chesamel-maintainer[bot]', '']) {
      expect(sweepAction(missed({ author }))).toMatchObject({ do: 'skip', why: expect.stringContaining('not reviewed') });
    }
  });

  test('a fork is skipped', () => {
    expect(sweepAction(missed({ fork: true })).do).toBe('skip');
  });

  test('CI not run or not finished on the head: skipped', () => {
    expect(sweepAction(missed({ ci: null })).do).toBe('skip');
    for (const status of ['queued', 'in_progress', 'waiting']) {
      expect(sweepAction(missed({ ci: { id: 1, status, conclusion: null, attempt: 2 } })).do).toBe('skip');
    }
  });

  test("a red first CI attempt is re-run once, as the gate does (Q7); a red retry is reviewed as red", () => {
    const red = withCheck('Build and test', 'failure');
    expect(sweepAction(missed({ ci: { id: 7, status: 'completed', conclusion: 'failure', attempt: 1 }, checks: red }))).toEqual({ do: 'retry', run: 7 });
    expect(sweepAction(missed({ ci: { id: 7, status: 'completed', conclusion: 'failure', attempt: 2 }, checks: red }))).toEqual({ do: 'review' });
  });

  test('a red Policy check that only waits for approval is not red; still waiting on a CI check is left for the next sweep', () => {
    expect(sweepAction(missed({ checks: withCheck('Policy check', 'failure', '<!-- policy-check: approval-only -->') }))).toEqual({ do: 'review' });
    const pending = GREEN_CHECKS.map((c) => (c.name === 'Cloudflare Pages' ? { ...c, status: 'in_progress', conclusion: null } : c));
    expect(sweepAction(missed({ checks: pending }))).toMatchObject({ do: 'skip', why: expect.stringContaining('finished') });
  });

  test('skips come before the retry: a reviewed or running head is never re-run', () => {
    const ci = { id: 7, status: 'completed', conclusion: 'failure', attempt: 1 };
    expect(sweepAction(missed({ ci, reviewed: true })).do).toBe('skip');
    expect(sweepAction(missed({ ci, running: true })).do).toBe('skip');
    expect(sweepAction(missed({ ci, author: 'someone-else' })).do).toBe('skip');
  });
});

test.describe('review run titles', () => {
  test('name their pull request, whatever started them', () => {
    expect(reviewRunPull('Agent review: #200')).toBe(200);
    expect(reviewRunPull('Agent review: #12 by hand')).toBe(12);
    expect(reviewRunPull('Agent review: #12 swept')).toBe(12);
  });

  test("the sweep's own runs and anything else name none", () => {
    for (const t of ['Agent review: sweep', 'Agent review', '', null, undefined, 'CI: #200', 'Agent review: #12 by someone', 'Agent review: #abc']) {
      expect(reviewRunPull(t)).toBeNull();
    }
  });
});

test.describe('the sweep in review.yml', () => {
  test('runs on a 15-minute schedule, as SWEEP_CRON says', () => {
    expect(SWEEP_CRON).toBe('7,22,37,52 * * * *');
    expect(yml).toMatch(new RegExp(`schedule:\\n\\s+- cron: '${SWEEP_CRON.replace(/\*/g, '\\*')}'`));
  });

  test('every run title names its pull request, so the sweep can see one in flight', () => {
    const runName = yml.match(/^run-name: (.*)$/m)?.[1] ?? '';
    expect(runName).toContain("github.event_name == 'schedule' && ': sweep'");
    // #793: 'again'; #1226: 'preview'
    expect(runName).toContain("format(': #{0} {1}', inputs.pr, inputs.missing_preview && 'preview' || inputs.sweep && 'swept' || inputs.unchanged && 'again' || 'by hand')");
    expect(runName).toContain("format(': #{0}', github.event.workflow_run.pull_requests[0].number)");
  });

  test('the sweep job runs only on the schedule, holds no secret and checks out only main', () => {
    const sweep = job('sweep');
    expect(sweep).toContain("if: github.event_name == 'schedule'");
    expect(sweep).not.toMatch(/secrets\.|environment:|create-github-app-token/);
    expect(sweep).toContain('GITHUB_TOKEN: ${{ github.token }}');
    expect(sweep).toMatch(/ref: main\n\s+persist-credentials: false\n\s+sparse-checkout: \.github\/agents/);
    expect(sweep).toContain('actions: write');
    expect(sweep).not.toMatch(/(checks|contents|pull-requests|issues): write/);
    expect(sweep).toContain('node .github/agents/review-sweep.ts');
  });

  test("the gate never runs on the schedule, and lets the sweep's own dispatches through", () => {
    const gate = job('gate');
    expect(gate).not.toContain('schedule');
    expect(gate).toContain(`contains(fromJSON('["JagpalSinghKooner","chesamel-bot[bot]","github-actions[bot]"]'), github.actor)`);
    expect(yml).toMatch(/sweep:\n\s+description: [^\n]+\n\s+required: false\n\s+default: false\n\s+type: boolean/);
  });

  test("a swept run's gate skips a head that got Agent review meanwhile; the sweep dispatches with sweep: true", () => {
    const gate = readFileSync('.github/agents/review-gate.ts', 'utf8');
    expect(gate).toMatch(/manual && String\(event\.inputs\?\.sweep\) === 'true'/);
    const sweep = readFileSync('.github/agents/review-sweep.ts', 'utf8');
    expect(sweep).toContain("inputs: { pr: String(pr.number), sweep: 'true' }");
    expect(sweep).toContain('rerun-failed-jobs');
  });
});
