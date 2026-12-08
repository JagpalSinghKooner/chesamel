// #974 (the Project Manager, 8 Dec 2026: yes): after the Project Manager
// restarts a Slack request that a second Needs changes sent to them, the
// Requester gets exactly one more Needs changes round; the next one goes to the
// Project Manager again, and a further restart again allows one more. A
// request still waiting for that restart (`needs-human` on it since its last
// press went to the Project Manager) sends every press to them. Rules in
// .github/agents/slack-approval.ts (changesSinceRestart(), changesWithPm()),
// read by slack-receive.ts's previewClick(); docs/agents/slack/restart-round.md.

import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import {
  PREVIEW_ACTION,
  PREVIEW_REPLY,
  PR_MARK,
  changesComment,
  changesFeedback,
  changesSentOn,
  changesSinceRestart,
  changesWithPm,
  needsChangesPressComment,
  previewStep,
  previewValue,
  restartReleasesPulls,
} from '../.github/agents/slack-approval.ts';
import { NEEDS_HUMAN, PROJECT_MANAGER } from '../.github/agents/engine.ts';

const SHA = 'a'.repeat(40);
const free = needsChangesPressComment({ pr: 77, sha: SHA, name: 'Sam', escalate: false, open: [], pm: PROJECT_MANAGER });
const toPm = needsChangesPressComment({ pr: 77, sha: SHA, name: 'Sam', escalate: true, open: [77], pm: PROJECT_MANAGER });

const changes = { id: PREVIEW_ACTION.changes, value: previewValue(77, SHA) };
const pr = { open: true, head: SHA, request: 40, previewPosted: true, approved: false };
/** The press as slack-receive.ts reads it: the request's chesamel-bot comments, in order, and its labels. */
const press = (bodies: string[], labels: string[] = []) =>
  previewStep({ request: 40, action: changes, user: 'U1', requester: 'U1', requesterName: 'Sam', pms: ['UPM'], pr, changesSoFar: changesSinceRestart(bodies), withPm: changesWithPm(bodies, labels) });

test.describe('a restart allows one more Needs changes (#974)', () => {
  test('presses are counted since the last one that went to the Project Manager', () => {
    expect(changesSinceRestart([])).toBe(0);
    expect(changesSinceRestart([free])).toBe(1);
    expect(changesSinceRestart([free, toPm])).toBe(0);
    expect(changesSinceRestart([free, toPm, 'Approved', free])).toBe(1);
    expect(changesSinceRestart([free, toPm, free, toPm])).toBe(0);
    // A quoted marker isn't a press.
    expect(changesSinceRestart([free, `quoted ${toPm}`])).toBe(1);
  });

  test('the first and second presses are as before (#952)', () => {
    expect(press([])).toMatchObject({ do: 'changes', escalate: false });
    expect(press([free])).toMatchObject({ do: 'changes', escalate: true });
  });

  test('before the restart, with needs-human still on the request, a press goes to the Project Manager again', () => {
    expect(changesWithPm([free, toPm], [NEEDS_HUMAN])).toBe(true);
    expect(press([free, toPm], [NEEDS_HUMAN])).toMatchObject({ do: 'changes', escalate: true });
    expect(press([free, toPm, toPm], [NEEDS_HUMAN, 'slack-request'])).toMatchObject({ escalate: true });
  });

  test('after the restart (needs-human taken off), exactly one more round, then the Project Manager again', () => {
    expect(changesWithPm([free, toPm], [])).toBe(false);
    expect(press([free, toPm])).toMatchObject({ do: 'changes', escalate: false });
    expect(press([free, toPm, free])).toMatchObject({ do: 'changes', escalate: true });
  });

  test('a further restart allows one more again, however many presses went to the Project Manager while it waited', () => {
    expect(press([free, toPm, free, toPm])).toMatchObject({ escalate: false });
    expect(press([free, toPm, free, toPm, free])).toMatchObject({ escalate: true });
    expect(press([free, toPm, toPm, toPm])).toMatchObject({ escalate: false });
    expect(press([free, toPm, toPm, toPm, free])).toMatchObject({ escalate: true });
  });

  test('needs-human for another reason never sends the first press to the Project Manager', () => {
    expect(changesWithPm([], [NEEDS_HUMAN])).toBe(false);
    expect(press([], [NEEDS_HUMAN])).toMatchObject({ escalate: false });
    // Restarted and given its one more round; a later needs-human waits on that round's own count.
    expect(changesWithPm([free, toPm, free], [NEEDS_HUMAN])).toBe(false);
  });

  test('slack-receive.ts reads the count since the restart and the request\'s labels', () => {
    const src = readFileSync('.github/agents/slack-receive.ts', 'utf8');
    expect(src).toMatch(/changesSinceRestart\(/);
    expect(src).toMatch(/changesWithPm\([^)]*labels\(issue\)/);
    expect(src).not.toMatch(/changesBefore = changesSoFar\(/);
  });
});

const reply = (escalated: boolean) => changesComment({ sha: SHA, name: 'Sam', request: 40, words: 'Bigger heading.', escalated });

test.describe('the extra round on the same Preview head (#974)', () => {
  test('a reply kept for the Project Manager is marked on the pull request, and the mark stays out of the Diary and the fix run', () => {
    expect(reply(true).split('\n').slice(0, 2)).toEqual([PR_MARK.changes(SHA), PR_MARK.changesKept]);
    expect(reply(false)).not.toContain(PR_MARK.changesKept);
    expect(changesFeedback(reply(true))).not.toContain('<!--');
    expect(changesFeedback(reply(true)).startsWith('## Needs changes in Slack')).toBe(true);
  });

  test('only a reply that went back to be changed counts as sent back on the head', () => {
    expect(changesSentOn([reply(false)], SHA)).toBe(true);
    expect(changesSentOn([reply(true)], SHA)).toBe(false);
    expect(changesSentOn([reply(true), reply(false)], SHA)).toBe(true);
    expect(changesSentOn([reply(false)], 'b'.repeat(40))).toBe(false);
  });

  test('after the restart, a press on the escalated head starts the extra round', () => {
    const p = { ...pr, changesSent: changesSentOn([reply(true)], SHA) };
    const bodies = [free, toPm];
    expect(previewStep({ request: 40, action: changes, user: 'U1', requester: 'U1', requesterName: 'Sam', pms: ['UPM'], pr: p, changesSoFar: changesSinceRestart(bodies), withPm: false })).toMatchObject({ do: 'changes', escalate: false });
  });

  test('restarted before the escalated reply came, the press starts the extra round; before the restart it is still asked for the Project Manager', () => {
    const base = { request: 40, action: changes, user: 'U1', requester: 'U1', requesterName: 'Sam', pms: ['UPM'], pr, pending: { pr: 77, sha: SHA, escalated: true }, changesSoFar: 0 };
    expect(previewStep({ ...base, withPm: false })).toMatchObject({ do: 'changes', escalate: false });
    expect(previewStep({ ...base, withPm: true })).toEqual({ do: 'reply', text: PREVIEW_REPLY.changesToPm });
  });
});

test.describe('the restart frees the request\'s pull requests (#974)', () => {
  test('only when the request\'s last press went to the Project Manager', () => {
    expect(restartReleasesPulls([])).toBe(false);
    expect(restartReleasesPulls([free])).toBe(false);
    expect(restartReleasesPulls([free, toPm])).toBe(true);
    expect(restartReleasesPulls([free, toPm, free])).toBe(false);
  });

  test('dispatch.ts restart() takes needs-human off the request\'s open agent pull requests, then the fix run turns auto-merge back on (#577)', () => {
    const src = readFileSync('.github/agents/dispatch.ts', 'utf8');
    const body = src.slice(src.indexOf('async function restart('), src.indexOf('async function fixRunning('));
    expect(body).toMatch(/restartReleasesPulls\(/);
    expect(body).toMatch(/requestPulls\(/);
    expect(src).toMatch(/for \(const x of await requestPulls\([^)]*\)\) await removeLabel\(x, NEEDS_HUMAN\)/);
  });

  test('slack-receive.ts reads changesSent with changesSentOn()', () => {
    const src = readFileSync('.github/agents/slack-receive.ts', 'utf8');
    expect(src).toMatch(/changesSent: changesSentOn\(/);
  });
});
