import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { BOT, PROJECT_MANAGER } from '../.github/agents/engine';
import { APPROVAL_ONLY_MARKER, TITLES, hasRealReview, onlyDidntRun, posted, sweepAction, type CheckRun, type SweepPull } from '../.github/agents/review-rules';
import { GREEN_CHECKS, withCheck } from '../.github/agents/review-fixtures';

// #454: a pull request held only by its `Policy check` got a red "A required
// check is red, so the Reviewer didn't run" `Agent review`, and once the check
// went green the sweep skipped it as already reviewed (PR #440 at 232f469). The
// sweep now treats a head whose only `Agent review` didn't run as unreviewed,
// and reviews it once every required check is green, with no new commit.

/** The title verdict.ts posts for a "didn't run" review, as on PR #440. */
const DIDNT_RUN = posted({ outcome: 'red-check', reasons: ['`Policy check` is failure'], action: { do: 'comment' }, run: 'https://example.test/run' }).title;

/** PR #440 after the approval: CI and `Policy check` green, the head's only `Agent review` a "didn't run" one. */
const held = (over: Partial<SweepPull> = {}): SweepPull => ({
  number: 440,
  author: PROJECT_MANAGER,
  fork: false,
  ci: { id: 47290000000, status: 'completed', conclusion: 'success', attempt: 1, finishedAt: '2026-12-05T21:40:00Z' },
  reviewed: true,
  didntRun: true,
  running: false,
  checks: GREEN_CHECKS,
  ...over,
});
const now = Date.parse('2026-12-05T22:10:00Z');

test.describe('which Agent reviews count as a review (#454)', () => {
  test('the "didn\'t run" title is the red-check one verdict.ts posts', () => {
    expect(DIDNT_RUN.startsWith(TITLES['red-check'])).toBe(true);
  });

  test('a head whose only reviews didn\'t run has no real review', () => {
    expect(hasRealReview([DIDNT_RUN])).toBe(false);
    expect(hasRealReview([DIDNT_RUN, 'Red check: 2 failing'])).toBe(false);
    expect(onlyDidntRun([DIDNT_RUN])).toBe(true);
  });

  test('any other review on the head is a real one, whatever the order', () => {
    for (const other of [TITLES.pass, TITLES['send-back'], TITLES.blocked, TITLES['run-failed'], TITLES.behind]) {
      expect(hasRealReview([DIDNT_RUN, other])).toBe(true);
      expect(hasRealReview([other, DIDNT_RUN])).toBe(true);
      expect(onlyDidntRun([other, DIDNT_RUN])).toBe(false);
    }
  });

  test('no review at all is neither', () => {
    expect(hasRealReview([])).toBe(false);
    expect(onlyDidntRun([])).toBe(false);
  });
});

test.describe('the sweep reviews a head whose Agent review didn\'t run (#454)', () => {
  test('PR #440 after its Policy check went green: review, with no new commit', () => {
    expect(sweepAction(held(), now)).toEqual({ do: 'review' });
  });

  test('every pull request the sweep watches: agent-pr ones by chesamel-bot too', () => {
    expect(sweepAction(held({ author: BOT }), now)).toEqual({ do: 'review' });
  });

  test('a Policy check that only waits (approval or a green Agent review) isn\'t red, as the gate counts it', () => {
    const checks = withCheck('Policy check', 'failure', `${APPROVAL_ONLY_MARKER}\nwaits: not a fix round.`);
    expect(sweepAction(held({ checks }), now)).toEqual({ do: 'review' });
  });

  test('a required check still red: skipped, so no second "didn\'t run" review', () => {
    expect(sweepAction(held({ checks: withCheck('Policy check', 'failure') }), now)).toMatchObject({ do: 'skip', why: expect.stringContaining('still red') });
    expect(sweepAction(held({ checks: withCheck('Build and test', 'failure') }), now)).toMatchObject({ do: 'skip', why: expect.stringContaining('still red') });
  });

  test('a CI check not finished or missing: skipped until it is green', () => {
    const pending: CheckRun[] = GREEN_CHECKS.map((c) => (c.name === 'Cloudflare Pages' ? { ...c, status: 'in_progress', conclusion: null } : c));
    expect(sweepAction(held({ checks: pending }), now)).toMatchObject({ do: 'skip', why: expect.stringContaining('green') });
    expect(sweepAction(held({ checks: GREEN_CHECKS.filter((c) => c.name !== 'URL parity on Preview') }), now)).toMatchObject({ do: 'skip' });
  });

  test('a Policy check re-running after the approval: skipped until it finishes', () => {
    const rerunning: CheckRun[] = GREEN_CHECKS.map((c) => (c.name === 'Policy check' ? { ...c, status: 'in_progress', conclusion: null } : c));
    expect(sweepAction(held({ checks: rerunning }), now)).toMatchObject({ do: 'skip', why: expect.stringContaining('Policy check') });
    expect(sweepAction(held({ checks: GREEN_CHECKS.filter((c) => c.name !== 'Policy check') }), now)).toMatchObject({ do: 'skip' });
  });

  test('a real review on the head is still never repeated', () => {
    expect(sweepAction(held({ didntRun: false }), now)).toMatchObject({ do: 'skip', why: expect.stringContaining('already has') });
    expect(sweepAction(held({ didntRun: undefined }), now)).toMatchObject({ do: 'skip', why: expect.stringContaining('already has') });
  });

  test('a review already queued or running, or CI inside its grace: skipped as for any head', () => {
    expect(sweepAction(held({ running: true }), now)).toMatchObject({ do: 'skip', why: expect.stringContaining('running') });
    expect(sweepAction(held(), Date.parse('2026-12-05T21:45:00Z'))).toMatchObject({ do: 'skip', why: expect.stringContaining('minutes') });
  });

  test('anyone else\'s pull request and forks stay skipped', () => {
    expect(sweepAction(held({ author: 'someone-else' }), now).do).toBe('skip');
    expect(sweepAction(held({ fork: true }), now).do).toBe('skip');
  });
});

test.describe('the scripts read the titles (#454)', () => {
  const sweep = readFileSync('.github/agents/review-sweep.ts', 'utf8');
  const gate = readFileSync('.github/agents/review-gate.ts', 'utf8');

  test('the sweep reads every Agent review on the head before counting it unreviewed', () => {
    expect(sweep).toContain('didntRun');
    expect(sweep).toMatch(/onlyDidntRun\(/);
    expect(sweep).toMatch(/check_name=\$\{encodeURIComponent\(AGENT_REVIEW\)\}&filter=all/);
  });

  test("a swept gate doesn't skip a head whose only Agent review didn't run", () => {
    expect(gate).toMatch(/hasRealReview\(done\.check_runs/);
    expect(gate).not.toMatch(/done\.check_runs\.some\(\(c\) => c\.app\?\.slug === BOT_APP\)\)/);
  });
});
