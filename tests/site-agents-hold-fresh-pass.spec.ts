import { test, expect } from '@playwright/test';
import { HOLD_MARKER, closedEarlyComment, liftedBy, productionHold, readUncheckedHoldInput, type CheckRun, type HoldInput, type RedIssue } from '../.github/policy/hold';

// #255: a production-check pass lifts the hold only if its run started after
// the newest red issue opened (`run_started_at`, so a re-run counts). The
// Project Manager's answer, 3 Dec 2026. Before it, a manual run that opened
// the issue left the head's older push pass standing, and closing the issue
// lifted the hold at once (#244, 2 Dec).

const HEAD = '8e1f19f';
// The 2 Dec timeline, from #255's evidence.
const PUSH_PASS = '2026-12-02T22:57:41Z';
const MANUAL_FAIL = '2026-12-02T23:04:56Z';
const OPENED = '2026-12-02T23:08:46Z';
const CLOSED = '2026-12-02T23:10:30Z';

const red = (over: Partial<RedIssue> = {}): RedIssue => ({ number: 244, state: 'closed', created_at: OPENED, closed_at: CLOSED, ...over });
let ids = 0;
const run = (head_sha: string, created_at: string, over: Partial<CheckRun> = {}): CheckRun => ({
  id: ++ids,
  head_sha,
  conclusion: 'success',
  event: 'push',
  created_at,
  run_started_at: created_at,
  ...over,
});

/** What hold-run.ts's decide step comments on when the issue closes: the hold waits on that issue. */
const commentsOnClose = (input: HoldInput, issue: number) => {
  const hold = productionHold(input);
  return hold && !hold.open && hold.issue === issue ? closedEarlyComment(hold) : null;
};

test('2 Dec: a manual-run red issue closed early keeps the hold on the head and gets the comment', () => {
  const runs = [run(HEAD, PUSH_PASS), run(HEAD, MANUAL_FAIL, { conclusion: 'failure', event: 'workflow_dispatch' })];
  const input: HoldInput = { issues: [red()], runs, head: HEAD };
  expect(productionHold(input)).toEqual({ issue: 244, open: false, sha: HEAD });
  const body = commentsOnClose(input, 244);
  expect(body).not.toBeNull();
  expect(body!.startsWith(HOLD_MARKER(HEAD))).toBe(true);
  expect(body).toContain(`it waits for a green production check on \`${HEAD}\``);
});

test('a pass older than the red issue does not lift the hold; re-running that run after the issue opened does', () => {
  const pass = run(HEAD, PUSH_PASS);
  const old: HoldInput = { issues: [red()], runs: [pass], head: HEAD };
  expect(productionHold(old)).not.toBeNull();
  // A re-run keeps the run's id, event and created_at; run_started_at moves to the new attempt.
  const rerun = { ...pass, run_started_at: '2026-12-02T23:20:00Z' };
  const fresh: HoldInput = { issues: [red()], runs: [rerun], head: HEAD };
  expect(productionHold(fresh)).toBeNull();
  // production-hold.yml wakes on that re-run's success and lifts.
  expect(liftedBy(fresh, rerun.id)).toBe(true);
});

test("a run that started before the issue opened doesn't count, even if it finished after", () => {
  const runs = [run(HEAD, '2026-12-02T23:05:00Z')];
  expect(productionHold({ issues: [red()], runs, head: HEAD })).toEqual({ issue: 244, open: false, sha: HEAD });
});

test("a later merge's push pass, started after the issue opened, lifts it", () => {
  const runs = [run(HEAD, PUSH_PASS), run('fix', '2026-12-02T23:30:00Z')];
  expect(productionHold({ issues: [red()], runs, head: 'fix' })).toBeNull();
});

test('a push-run failure still holds until a pass after it, as #218 intended', () => {
  const runs = [run('broke', '2026-12-02T20:00:00Z', { conclusion: 'failure' }), run('fix', '2026-12-02T20:50:00Z')];
  const issue = red({ number: 210, created_at: '2026-12-02T20:04:00Z', closed_at: '2026-12-02T20:44:12Z' });
  expect(productionHold({ issues: [issue], runs: runs.slice(0, 1), head: 'broke' })).not.toBeNull();
  expect(productionHold({ issues: [issue], runs, head: 'fix' })).toBeNull();
});

test('the newest red issue to open sets the bar, not an older one', () => {
  const older = red({ number: 210, created_at: '2026-12-02T20:04:00Z', closed_at: '2026-12-02T20:44:12Z' });
  // A pass after #210 opened but before #244 opened proves nothing about #244.
  const runs = [run(HEAD, '2026-12-02T21:00:00Z')];
  expect(productionHold({ issues: [older, red()], runs, head: HEAD })).toEqual({ issue: 244, open: false, sha: HEAD });
});

test("readUncheckedHoldInput passes GitHub's created_at and run_started_at through to the rule", async () => {
  const answers: Record<string, unknown> = {
    '/issues': [red()],
    '/commits/main': { sha: HEAD },
    '/actions/': { workflow_runs: [run(HEAD, PUSH_PASS)] },
  };
  const get = (async (path: string) => answers[Object.keys(answers).find((k) => path.startsWith(k))!]) as <T>(path: string) => Promise<T>;
  const input = await readUncheckedHoldInput(get);
  expect(input.issues[0].created_at).toBe(OPENED);
  expect(input.runs[0].run_started_at).toBe(PUSH_PASS);
  expect(productionHold(input)).toEqual({ issue: 244, open: false, sha: HEAD });
});
