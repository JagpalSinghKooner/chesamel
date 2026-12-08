// #928 (follow-up of #920, #272: every step safe to re-run): the `slack` job
// sends kind `request` again when the same Slack message finds its record
// open with no Coordinator outcome yet, so a dispatch that failed after the
// issue opened still reaches the Coordinator's intake. The rule is the pure
// intakeNotStarted() in coordinator-rules.ts; slack-receive.ts by its source.

import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { MARK, COORDINATOR_MARK_PREFIX, coordinatorRunInFlight, intakeNotStarted } from '../.github/agents/coordinator-rules.ts';
import { BOT, NEEDS_HUMAN, PROJECT_MANAGER, SLACK_REQUEST } from '../.github/agents/engine.ts';
import { withState } from '../.github/agents/slack-summary.ts';
import { WAIT_MARK } from '../.github/agents/usage-limit.ts';

const BODY = '<!-- slack-request: {} -->\n## Slack request\n';
const fresh = { open: true, labels: [SLACK_REQUEST], body: BODY, comments: [] as { author: string | null; body: string | null }[] };

test.describe('#928: the intake is asked for again while the Coordinator has left no outcome', () => {
  test('an open record with no Coordinator comment, state or needs-human is sent again', () => {
    expect(intakeNotStarted(fresh)).toBe(true);
  });

  test('a closed record never is', () => {
    expect(intakeNotStarted({ ...fresh, open: false })).toBe(false);
  });

  test('every Coordinator outcome on it stops a second dispatch', () => {
    for (const mark of Object.values(MARK)) {
      expect(mark.startsWith(COORDINATOR_MARK_PREFIX)).toBe(true);
      expect(intakeNotStarted({ ...fresh, comments: [{ author: BOT, body: `${mark}\nTaken in.` }] })).toBe(false);
    }
  });

  test('a usage-limit wait on it stops a second dispatch (that run starts again by itself)', () => {
    expect(intakeNotStarted({ ...fresh, comments: [{ author: BOT, body: `${WAIT_MARK}\nWaiting, wait 1 of 3.` }] })).toBe(false);
  });

  test('needs-human (a stopped run, waiting for the Project Manager) stops it', () => {
    expect(intakeNotStarted({ ...fresh, labels: [SLACK_REQUEST, NEEDS_HUMAN] })).toBe(false);
  });

  test('a Request Summary state in the body stops it', () => {
    const body = withState(BODY, { stage: 'summary', n: 1, items: [{ page: 'Home page', change: 'The heading changes.', same: 'Everything else.' }], at: '2026-12-08T10:00:00Z' });
    expect(intakeNotStarted({ ...fresh, body })).toBe(false);
  });

  test("a marker in anyone else's comment counts for nothing", () => {
    expect(intakeNotStarted({ ...fresh, comments: [{ author: PROJECT_MANAGER, body: MARK.taken }, { author: 'someone', body: WAIT_MARK }] })).toBe(true);
    expect(intakeNotStarted({ ...fresh, comments: [{ author: BOT, body: 'Received' }] })).toBe(true);
  });

  test('slack-receive.ts reads the known record and sends kind request again, as chesamel-bot, only through the rule', () => {
    const src = readFileSync('.github/agents/slack-receive.ts', 'utf8');
    expect(src).toContain('if (known) return knownRecord(known);');
    const start = src.indexOf('async function knownRecord');
    const fn = src.slice(start, src.indexOf('\n}\n', start));
    expect(fn).toContain('intakeNotStarted(');
    expect(fn).toMatch(/if \(!again\) return `nothing: this message is already #\$\{n\}`;/);
    expect(fn).toMatch(/dispatch\(\{ kind: 'request', ticket: n, actor: BOT,/);
    // The rule is read before the dispatch, so a record with an outcome never starts a second intake.
    expect(fn.indexOf('intakeNotStarted(')).toBeLessThan(fn.indexOf('dispatch('));
  });
});

test.describe('#928: never a second intake while one is queued or running', () => {
  const run = (display_title: string, status: string) => ({ display_title, status });

  test('an unfinished Coordinator run named for the record holds the dispatch back', () => {
    for (const status of ['queued', 'in_progress', 'pending', 'waiting', 'requested']) expect(coordinatorRunInFlight([run('Coordinator: intake #42', status)], 42)).toBe(true);
    expect(coordinatorRunInFlight([run('Coordinator: split #42', 'queued')], 42)).toBe(true);
  });

  test('a finished run, another ticket or the watch does not', () => {
    expect(coordinatorRunInFlight([run('Coordinator: intake #42', 'completed')], 42)).toBe(false);
    expect(coordinatorRunInFlight([run('Coordinator: intake #420', 'queued'), run('Coordinator: intake #4', 'in_progress'), run('Coordinator: watch', 'queued')], 42)).toBe(false);
    expect(coordinatorRunInFlight([], 42)).toBe(false);
  });

  test('slack-receive.ts reads the runs with the job token before sending again', () => {
    const src = readFileSync('.github/agents/slack-receive.ts', 'utf8');
    const start = src.indexOf('async function knownRecord');
    const fn = src.slice(start, src.indexOf('\n}\n', start));
    expect(fn).toContain('coordinatorRunInFlight(');
    expect(fn.indexOf('coordinatorRunInFlight(')).toBeLessThan(fn.indexOf('dispatch('));
    expect(src).toContain('/actions/workflows/role-coordinator.yml/runs?per_page=50');
  });
});
