import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import {
  MAX_WAITS,
  WAITING_WORKFLOWS,
  limitHit,
  limitPlan,
  resetTime,
  retryDecision,
  retryInputs,
  sleepSeconds,
  waitComment,
  waitFailedComment,
  waitPayloadProblem,
  waitRunPull,
  type WaitPayload,
} from '../.github/agents/usage-limit.ts';

// #322: a run that ends on the Claude usage limit waits for the reset and runs
// again (decisions 1 to 5 on #322).

const LINE = "You've hit your 5-hour limit · resets 10:40pm (UTC)";
const at = (iso: string) => new Date(iso);
const NOW = at('2026-12-03T21:19:15Z');

test.describe('limitHit and resetTime', () => {
  test("3 Dec's message is read (#304, #305, #320)", () => {
    expect(limitHit(LINE)).toEqual({ line: LINE, resets: '10:40pm (UTC)' });
    expect(limitHit(`Some text\n${LINE}\nmore`)?.resets).toBe('10:40pm (UTC)');
    expect(limitHit("You've hit your weekly limit · resets Dec 9, 3pm (UTC)")?.resets).toBe('Dec 9, 3pm (UTC)');
  });

  test('any other final message is no limit', () => {
    expect(limitHit('Opened #350.')).toBeNull();
    expect(limitHit('')).toBeNull();
    expect(limitHit(undefined)).toBeNull();
  });

  test('a time alone is its next occurrence', () => {
    expect(resetTime('10:40pm (UTC)', NOW)?.toISOString()).toBe('2026-12-03T22:40:00.000Z');
    expect(resetTime('11pm (UTC)', NOW)?.toISOString()).toBe('2026-12-03T23:00:00.000Z');
    expect(resetTime('2am (UTC)', NOW)?.toISOString()).toBe('2026-12-04T02:00:00.000Z');
    expect(resetTime('12am', NOW)?.toISOString()).toBe('2026-12-04T00:00:00.000Z');
    expect(resetTime('12:30pm (UTC)', NOW)?.toISOString()).toBe('2026-12-04T12:30:00.000Z');
  });

  test('a date and time', () => {
    expect(resetTime('Dec 9, 3pm (UTC)', NOW)?.toISOString()).toBe('2026-12-09T15:00:00.000Z');
    expect(resetTime('Jan 2 at 3:30am (UTC)', NOW)?.toISOString()).toBe('2027-01-02T03:30:00.000Z');
  });

  test('another zone or nonsense is not read', () => {
    expect(resetTime('10:40pm (America/New_York)', NOW)).toBeNull();
    expect(resetTime('soon', NOW)).toBeNull();
    expect(resetTime('13pm (UTC)', NOW)).toBeNull();
  });
});

test.describe('limitPlan', () => {
  test('waits until 5 minutes after the reset (decision 1)', () => {
    const p = limitPlan(LINE, NOW, 0);
    expect(p).toMatchObject({ do: 'wait', wait: 1, resets: '10:40pm (UTC)' });
    expect(p.do === 'wait' && p.until.toISOString()).toBe('2026-12-03T22:45:00.000Z');
  });

  test('no limit, no plan', () => {
    expect(limitPlan('Done.', NOW, 0)).toEqual({ do: 'none' });
  });

  test(`up to ${MAX_WAITS} waits, then escalates (decision 2)`, () => {
    expect(limitPlan(LINE, NOW, 2)).toMatchObject({ do: 'wait', wait: 3 });
    expect(limitPlan(LINE, NOW, 3)).toMatchObject({ do: 'escalate' });
  });

  test('a reset longer than a job can wait, or unreadable, escalates', () => {
    expect(limitPlan("You've hit your weekly limit · resets Dec 9, 3pm (UTC)", NOW, 0)).toMatchObject({ do: 'escalate' });
    expect(limitPlan("You've hit your 5-hour limit · resets whenever", NOW, 0)).toMatchObject({ do: 'escalate' });
  });

  test('the comment names the reset time and the wait count', () => {
    const c = waitComment({ who: 'The Developer', until: at('2026-12-03T22:45:00Z'), resets: '10:40pm (UTC)', wait: 2, run: 'https://x' });
    expect(c).toContain('resets 10:40pm (UTC)');
    expect(c).toContain('2026-12-03 22:45 UTC');
    expect(c).toContain(`wait 2 of ${MAX_WAITS}`);
  });
});

const role: WaitPayload = { workflow: 'role-developer.yml', subject: 229, mode: 'fix', waits: 1, until: '2026-12-03T22:45:00.000Z', run_id: 1000 };
const review: WaitPayload = { workflow: 'review.yml', subject: 305, mode: 'review', head: 'a'.repeat(40), waits: 1, until: '2026-12-03T22:45:00.000Z', run_id: 1000 };

test.describe('the payload', () => {
  test('a good payload passes', () => {
    expect(waitPayloadProblem(role)).toBeNull();
    expect(waitPayloadProblem(review)).toBeNull();
  });

  test('anything else is refused', () => {
    expect(waitPayloadProblem(null)).not.toBeNull();
    expect(waitPayloadProblem({ ...role, workflow: 'consolidation.yml' })).toContain("doesn't wait");
    expect(waitPayloadProblem({ ...role, workflow: '../x.yml' })).not.toBeNull();
    expect(waitPayloadProblem({ ...role, mode: 'split' })).not.toBeNull();
    expect(waitPayloadProblem({ ...review, head: 'abc' })).not.toBeNull();
    expect(waitPayloadProblem({ ...role, waits: 0 })).not.toBeNull();
    expect(waitPayloadProblem({ ...role, waits: MAX_WAITS + 1 })).not.toBeNull();
    expect(waitPayloadProblem({ ...role, until: 'later' })).not.toBeNull();
    expect(waitPayloadProblem({ ...role, subject: -1 })).not.toBeNull();
  });

  test('the sleep is clamped to the job', () => {
    expect(sleepSeconds('2026-12-03T22:45:00Z', NOW)).toBe(5145);
    expect(sleepSeconds('2026-12-03T20:00:00Z', NOW)).toBe(0);
    expect(sleepSeconds('2026-12-09T00:00:00Z', NOW)).toBe(345 * 60);
  });

  test('the retry starts the same run with waits set', () => {
    expect(retryInputs(role)).toEqual({ ticket: '229', mode: 'fix', waits: '1' });
    expect(retryInputs(review)).toEqual({ pr: '305', sweep: 'true', waits: '1' });
  });
});

test.describe('retryDecision (decision 4)', () => {
  const calm = { open: true, labels: ['in-progress', 'role:developer'], newerRuns: [] };

  test('nothing moved: retry', () => {
    expect(retryDecision(role, calm)).toEqual({ retry: true });
    expect(retryDecision(review, { ...calm, head: review.head, reviewed: false })).toEqual({ retry: true });
  });

  test("a Coordinator check runs on a closed request, so closed is no move there (Agent review of 2120b5d)", () => {
    const check: WaitPayload = { ...role, workflow: 'role-coordinator.yml', mode: 'check' };
    expect(retryDecision(check, { ...calm, open: false })).toEqual({ retry: true });
    expect(retryDecision(check, { ...calm, open: false, labels: ['needs-human'] })).toMatchObject({ retry: false });
    expect(retryDecision(check, { ...calm, open: false, newerRuns: [{ id: 1001, title: 'Coordinator: check #229' }] })).toMatchObject({ retry: false });
    expect(retryDecision({ ...check, mode: 'split' }, { ...calm, open: false })).toMatchObject({ retry: false });
  });

  test('closed, needs-human or needs-info: no retry', () => {
    expect(retryDecision(role, { ...calm, open: false })).toMatchObject({ retry: false });
    expect(retryDecision(role, { ...calm, labels: ['needs-human'] })).toMatchObject({ retry: false });
    expect(retryDecision(role, { ...calm, labels: ['needs-info'] })).toMatchObject({ retry: false });
  });

  test('a newer run of the same subject: no retry; of another subject, or older, it still retries', () => {
    expect(retryDecision(role, { ...calm, newerRuns: [{ id: 1001, title: 'Developer: fix #229' }] })).toMatchObject({ retry: false });
    expect(retryDecision(role, { ...calm, newerRuns: [{ id: 1001, title: 'Developer: fix #2290' }] })).toEqual({ retry: true });
    expect(retryDecision(role, { ...calm, newerRuns: [{ id: 999, title: 'Developer: fix #229' }] })).toEqual({ retry: true });
  });

  test("a review's head moved, or it was reviewed: no retry", () => {
    expect(retryDecision(review, { ...calm, head: 'b'.repeat(40), reviewed: false })).toMatchObject({ retry: false });
    expect(retryDecision(review, { ...calm, head: review.head, reviewed: true })).toMatchObject({ retry: false });
    expect(retryDecision(review, { ...calm, head: review.head, reviewed: false, newerRuns: [{ id: 1001, title: 'Agent review: #305 swept' }] })).toMatchObject({ retry: false });
  });
});

test.describe('the wiring', () => {
  const yml = (f: string) => readFileSync(`.github/workflows/${f}`, 'utf8');

  test('every Role and Agent review waits; Consolidation does not (decision 5)', () => {
    expect(Object.keys(WAITING_WORKFLOWS).sort()).toEqual(['review.yml', 'role-content-writer.yml', 'role-coordinator.yml', 'role-designer.yml', 'role-developer.yml', 'role-harness-developer.yml', 'role-seo-specialist.yml']);
    // #1291: its canary records the limit as a failure; no job starts usage-limit-wait.yml.
    expect(yml('consolidation.yml')).not.toContain('usage-limit-wait');
    expect(yml('consolidation.yml')).not.toMatch(/^ {2}usage-limit:$/m);
  });

  for (const f of Object.keys(WAITING_WORKFLOWS)) {
    test(`${f} takes waits, passes it on and sends the wait`, () => {
      const s = yml(f);
      expect(s).toMatch(/\n {6}waits:\n {8}description: [^\n]+\n {8}required: false\n {8}type: number\n {8}default: 0\n/);
      expect(s).toContain('- id: closeout\n');
      expect(s).toContain('WAITS: ${{ inputs.waits }}');
      expect(s).toContain('wait: ${{ steps.closeout.outputs.wait }}');
      expect(s).toContain('name: Wait for the usage limit');
      expect(s).toContain('gh workflow run usage-limit-wait.yml');
      expect(s).toContain('actions: write # start usage-limit-wait.yml only');
      // The modes the wait may restart are the ones the workflow takes.
      for (const mode of WAITING_WORKFLOWS[f]) if (f !== 'review.yml') expect(s).toContain(mode);
    });
  }

  test('the wait workflow: started by workflow_dispatch from a trusted actor, no secret', () => {
    const s = yml('usage-limit-wait.yml');
    expect(s).toMatch(/\non:\n  workflow_dispatch:\n/);
    expect(s).toContain('["github-actions[bot]","JagpalSinghKooner","chesamel-bot[bot]"]');
    expect(s).toContain('timeout-minutes: 360');
    expect(s).toContain('actions: write');
    // Only the failed job holds a secret; the waiting job never does.
    const waitJob = s.slice(s.indexOf('\n  wait:\n'), s.indexOf('\n  failed:\n'));
    expect(waitJob).not.toContain('secrets.');
  });

  test('a failed wait stops for the Project Manager, only on a trusted start (ADR-0010 decision 1)', () => {
    const s = yml('usage-limit-wait.yml');
    expect(s).toContain("if: failure() && contains(fromJSON('[\"github-actions[bot]\",\"JagpalSinghKooner\",\"chesamel-bot[bot]\"]'), github.actor)");
    expect(s).toContain('STEP: failed');
    const c = waitFailedComment({ pm: 'JagpalSinghKooner', p: role, run: 'https://x' });
    expect(c).toContain('@JagpalSinghKooner, the fix run on #229');
    expect(c).toContain('needs-human');
  });

  test('the sweep reads a waiting review as in flight', () => {
    expect(waitRunPull('Usage limit wait: Agent review #305')).toBe(305);
    expect(waitRunPull('Usage limit wait: role-developer.yml #305')).toBeNull();
    expect(readFileSync('.github/agents/review-sweep.ts', 'utf8')).toContain('waitRunPull(');
  });

  for (const script of ['report.ts', 'designer-apply.ts', 'coordinator-apply.ts', 'verdict.ts'])
    test(`${script} checks the usage limit`, () => {
      expect(readFileSync(`.github/agents/${script}`, 'utf8')).toContain('waitForLimit(');
    });
});
