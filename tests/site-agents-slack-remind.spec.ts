// #923 (part (d) of #18; ADR-0016 decisions 22 and 26, Q2 and Q3 on #18):
// the 24-hour reminder, the 5-day close and stand-ins for an absent
// Requester, from the pure rules in .github/agents/slack-remind.ts and
// .github/agents/slack-summary.ts, and the two jobs that run the due check
// with no `cron:` line.

import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import {
  CLOSED_TEXT,
  CLOSE_AFTER_MS,
  EXPIRED_MARK,
  HOUR_MS,
  REMINDED_MARK,
  REMINDER_HEAD,
  REMIND_AFTER_MS,
  dueStep,
  expiredComment,
  reminderMessage,
  remindedComment,
} from '../.github/agents/slack-remind.ts';
import {
  ACTION,
  BUTTON_TEXT,
  REPLY,
  actionValue,
  cancelReply,
  carried,
  mayStandIn,
  parseState,
  standInText,
  stateSection,
  threadStep,
  withState,
  type IntakeState,
  type SummaryItem,
} from '../.github/agents/slack-summary.ts';
import { coordinatorMode } from '../.github/agents/coordinator-rules.ts';
import { JOBS } from '../.github/agents/apps.ts';
import { BOT, SLACK_REQUEST } from '../.github/agents/engine.ts';

const REQUESTER = 'U0REQUEST01';
const COLLEAGUE = 'U0COLLEAG01';
const PM = 'U0CQALB9XJM';
const STRANGER = 'U0STRANGE01';
const PEOPLE = [
  { slack: REQUESTER, name: 'Alex', kind: 'Requester' },
  { slack: COLLEAGUE, name: 'Sam', kind: 'Content Editor' },
  { slack: PM, name: 'Jagpal', kind: 'Project Manager' },
];
const ITEMS: SummaryItem[] = [{ page: 'Home page', change: 'The hero heading reads "Built for growth".', same: 'Everything below the hero.' }];
const POSTED_AT = '2026-12-08T09:00:00.000Z';
const at = (hours: number) => new Date(Date.parse(POSTED_AT) + hours * HOUR_MS);
const state = (over: Partial<IntakeState> = {}): IntakeState => ({ stage: 'summary', n: 1, items: ITEMS, at: POSTED_AT, ...over });
const click = (kind: keyof typeof ACTION, n = 1) => ({ id: ACTION[kind], value: actionValue(42, n) });
const step = (over: Partial<Parameters<typeof threadStep>[0]> = {}) =>
  threadStep({ issue: 42, open: true, requester: REQUESTER, user: REQUESTER, state: state(), labels: [SLACK_REQUEST], text: 'hello', people: PEOPLE, ...over });

test.describe('the due rule: one reminder after 24 hours, closed after 5 days (decision 22, Q3)', () => {
  test('plain calendar time: 24 hours and 5 days', () => {
    expect(REMIND_AFTER_MS).toBe(24 * 60 * 60 * 1000);
    expect(CLOSE_AFTER_MS).toBe(5 * 24 * 60 * 60 * 1000);
  });

  test('nothing before 24 hours, one reminder at 24 hours, none again', () => {
    expect(dueStep(state(), at(23.9))).toMatchObject({ do: 'none' });
    expect(dueStep(state(), at(24))).toEqual({ do: 'remind' });
    expect(dueStep(state(), at(30))).toEqual({ do: 'remind' });
    const reminded = state({ reminded: at(24).toISOString() });
    expect(dueStep(reminded, at(30))).toMatchObject({ do: 'none' });
    expect(dueStep(reminded, at(119.9))).toMatchObject({ do: 'none' });
  });

  test('closed at 5 days, once its reminder went out', () => {
    expect(dueStep(state({ reminded: at(24).toISOString() }), at(120))).toEqual({ do: 'close' });
    // A reminder that never went out is sent first, so a stand-in gets their chance.
    expect(dueStep(state(), at(200))).toEqual({ do: 'remind' });
  });

  test('a weekend or a holiday counts like any other day', () => {
    // 2026-12-12 is a Saturday: 24 hours after Friday morning is still due.
    const friday = state({ at: '2026-12-11T09:00:00.000Z' });
    expect(dueStep(friday, new Date('2026-12-12T09:00:00.000Z'))).toEqual({ do: 'remind' });
    const christmasEve = state({ at: '2026-12-24T09:00:00.000Z', reminded: '2026-12-25T09:00:00.000Z' });
    expect(dueStep(christmasEve, new Date('2026-12-29T09:00:00.000Z'))).toEqual({ do: 'close' });
  });

  // #939: a Requester's question and an Add something are timed too (tests/site-agents-slack-unanswered.spec.ts).
  test('only a Request Summary, question or Add something waiting in Slack is reminded or closed', () => {
    for (const stage of ['pm-question', 'confirmed', 'cancelled', 'expired'] as const) {
      expect(dueStep(state({ stage }), at(500)), stage).toMatchObject({ do: 'none' });
    }
    expect(dueStep(null, at(500))).toMatchObject({ do: 'none' });
  });

  test('a summary posted before #923 has no time, so it is never reminded or closed', () => {
    const { at: _unused, ...old } = state();
    expect(dueStep(old, at(500))).toMatchObject({ do: 'none', why: expect.stringContaining('no posting time') });
  });

  test('a revised summary starts the clock again', () => {
    // Summary 2 posted at 100 hours: due at 124, not at 120.
    const revised = state({ n: 2, at: at(100).toISOString() });
    expect(dueStep(revised, at(120))).toMatchObject({ do: 'none' });
    expect(dueStep(revised, at(124))).toEqual({ do: 'remind' });
  });

  test('the reminder carries the summary again with the same three buttons, and Cancel request', () => {
    const m = reminderMessage(42, 3, ITEMS);
    expect(m.text.startsWith(REMINDER_HEAD)).toBe(true);
    const actions = m.blocks.find((b) => (b as { type: string }).type === 'actions') as { elements: { action_id: string; value: string; text: { text: string } }[] };
    expect(actions.elements.map((e) => e.action_id)).toEqual([ACTION.confirm, ACTION.change, ACTION.cancel]);
    expect(actions.elements.map((e) => e.text.text)).toEqual([BUTTON_TEXT.confirm, BUTTON_TEXT.change, BUTTON_TEXT.cancel]);
    expect(actions.elements.every((e) => e.value === actionValue(42, 3))).toBe(true);
  });

  test('the close says they can post again; the record says what happened', () => {
    expect(CLOSED_TEXT).toContain('5 days');
    expect(CLOSED_TEXT).toContain('post it again');
    expect(remindedComment(2).startsWith(REMINDED_MARK)).toBe(true);
    expect(expiredComment(2).startsWith(EXPIRED_MARK)).toBe(true);
    expect(expiredComment(2)).toContain('not planned');
  });
});

test.describe('the state keeps the time, the reminder and who posted (#923)', () => {
  test('round-trips through the issue body', () => {
    const s = state({ reminded: at(24).toISOString(), posted: [COLLEAGUE], standIn: COLLEAGUE, by: 'Sam', for: 'Alex', stage: 'confirmed' });
    expect(parseState(withState('Body', s))).toEqual(s);
  });

  test('a bad time or list is no state', () => {
    expect(parseState(withState('Body', { ...state(), at: 'yesterday' }))).toBeNull();
    expect(parseState(withState('Body', { ...state(), posted: [1] as unknown as string[] }))).toBeNull();
  });

  test('a new summary or question carries only who has posted', () => {
    expect(carried(state({ posted: [COLLEAGUE], reminded: at(24).toISOString(), standIn: COLLEAGUE }))).toEqual({ posted: [COLLEAGUE] });
    expect(carried(null)).toEqual({});
  });

  test('the record names a stand-in, and a request closed after 5 days', () => {
    expect(stateSection(state({ stage: 'confirmed', by: 'Sam', for: 'Alex' }))).toContain('confirmed by Sam, standing in for Alex');
    expect(stateSection(state({ stage: 'expired' }))).toContain('closed after 5 days with no answer');
  });

  test('the Coordinator never starts on a request closed after 5 days', () => {
    expect(coordinatorMode({ author: BOT, labels: [SLACK_REQUEST], open: true, slackRequester: true, slackStage: 'expired' }, [])).toBeNull();
  });
});

test.describe('stand-ins (decision 26, Q2 on #18)', () => {
  const reminded = state({ reminded: at(24).toISOString(), posted: [COLLEAGUE] });

  test('nobody stands in before the reminder (but the Project Manager, at any time since #963)', () => {
    expect(mayStandIn({ user: COLLEAGUE, requester: REQUESTER, state: state({ posted: [COLLEAGUE] }), people: PEOPLE })).toBe(false);
    // #941: their press does nothing but a private note saying why (tests/site-agents-slack-early-press.spec.ts).
    expect(step({ user: COLLEAGUE, state: state({ posted: [COLLEAGUE] }), action: click('confirm') })).toMatchObject({ do: 'too-early' });
    // A typed "cancel" from them is only noted as having posted, never a cancel.
    expect(step({ user: COLLEAGUE, state: state({ stage: 'question' }), text: 'cancel' })).toEqual({ do: 'posted' });
  });

  test('after the reminder, someone listed who has posted in the thread may confirm, change or cancel', () => {
    expect(mayStandIn({ user: COLLEAGUE, requester: REQUESTER, state: reminded, people: PEOPLE })).toBe(true);
    expect(step({ user: COLLEAGUE, state: reminded, action: click('confirm') })).toEqual({ do: 'confirm', n: 1, standIn: true });
    expect(step({ user: COLLEAGUE, state: reminded, action: click('change') })).toEqual({ do: 'change', n: 1, standIn: true });
    expect(step({ user: COLLEAGUE, state: reminded, action: click('cancel') })).toEqual({ do: 'cancel', standIn: true });
    expect(step({ user: COLLEAGUE, state: reminded, text: 'Cancel.' })).toEqual({ do: 'cancel', standIn: true });
  });

  test("the Project Manager may stand in after the reminder without having posted", () => {
    const noPosts = state({ reminded: at(24).toISOString() });
    expect(mayStandIn({ user: PM, requester: REQUESTER, state: noPosts, people: PEOPLE })).toBe(true);
    expect(step({ user: PM, state: noPosts, action: click('confirm') })).toEqual({ do: 'confirm', n: 1, standIn: true });
  });

  test("someone listed who hasn't posted, or anyone not listed, may not", () => {
    const noPosts = state({ reminded: at(24).toISOString() });
    expect(mayStandIn({ user: COLLEAGUE, requester: REQUESTER, state: noPosts, people: PEOPLE })).toBe(false);
    expect(step({ user: COLLEAGUE, state: noPosts, action: click('confirm') })).toMatchObject({ do: 'ignore' });
    expect(mayStandIn({ user: STRANGER, requester: REQUESTER, state: state({ reminded: at(24).toISOString(), posted: [STRANGER] }), people: PEOPLE })).toBe(false);
    expect(step({ user: STRANGER, state: reminded, action: click('confirm') })).toMatchObject({ do: 'ignore' });
  });

  test('a typed reply from someone listed is noted as having posted, once', () => {
    // #924 (decision 25): on a summary waiting for its buttons it is also judged as a possible addition.
    expect(step({ user: COLLEAGUE, text: 'Looks right to me' })).toEqual({ do: 'copy', restart: true, judge: true, posted: true });
    expect(step({ user: COLLEAGUE, state: state({ posted: [COLLEAGUE] }), text: 'Again' })).toEqual({ do: 'copy', restart: true, judge: true });
    expect(step({ user: COLLEAGUE, state: state({ stage: 'question' }), text: 'Looks right to me' })).toEqual({ do: 'posted' });
    expect(step({ user: COLLEAGUE, state: state({ stage: 'question', posted: [COLLEAGUE] }), text: 'Again' })).toMatchObject({ do: 'ignore' });
    // A click isn't a post, and a stranger is never noted.
    // #941: before the reminder the click gets only the private note, never a post.
    expect(step({ user: COLLEAGUE, action: click('confirm') })).toMatchObject({ do: 'too-early' });
    expect(step({ user: STRANGER, text: 'Hi' })).toMatchObject({ do: 'ignore' });
    // Without people.json (as before #923), only the Requester counts.
    expect(step({ user: COLLEAGUE, people: undefined, state: reminded, action: click('confirm') })).toMatchObject({ do: 'ignore' });
  });

  test("the Requester's answer ends the stand-in's chance", () => {
    // Change something moves the stage on, so the reminder is no longer unanswered.
    const changed = state({ stage: 'change', reminded: at(24).toISOString(), posted: [COLLEAGUE] });
    expect(mayStandIn({ user: COLLEAGUE, requester: REQUESTER, state: changed, people: PEOPLE })).toBe(false);
    // A revised summary has no reminder yet.
    expect(mayStandIn({ user: COLLEAGUE, requester: REQUESTER, state: state({ n: 2, posted: [COLLEAGUE] }), people: PEOPLE })).toBe(false);
  });

  test("a stand-in who pressed Change something may give the reply it asks for, which restarts the intake", () => {
    const changing = state({ stage: 'change', posted: [COLLEAGUE], standIn: COLLEAGUE });
    expect(step({ user: COLLEAGUE, state: changing, text: 'Make it green' })).toEqual({ do: 'copy', restart: true, standIn: true });
    // Anyone else's reply then restarts nothing: it is only noted as having posted.
    expect(step({ user: PM, state: changing, text: 'Make it blue' })).toEqual({ do: 'posted' });
    // The Requester always may.
    expect(step({ state: changing, text: 'Make it red' })).toEqual({ do: 'copy', restart: true });
  });

  test('the Requester answers as before, never as a stand-in', () => {
    expect(step({ state: reminded, action: click('confirm') })).toEqual({ do: 'confirm', n: 1 });
    expect(mayStandIn({ user: REQUESTER, requester: REQUESTER, state: reminded, people: PEOPLE })).toBe(false);
  });

  test('the thread names who stood in for whom', () => {
    expect(standInText('confirm', 'Sam', 'Alex')).toBe('Confirmed by Sam, standing in for Alex.');
    expect(standInText('cancel', 'Jagpal', 'Alex')).toBe('Cancelled by Jagpal, standing in for Alex.');
    expect(cancelReply(0, null)).toBe(REPLY.cancelled);
    expect(cancelReply(0, { by: 'Sam', for: 'Alex' })).toBe('Cancelled by Sam, standing in for Alex. Nothing was started.');
    expect(cancelReply(2, { by: 'Sam', for: 'Alex' })).toBe('Cancelled by Sam, standing in for Alex. Work had already started on 2 parts, so the Project Manager decides what happens to them.');
  });
});

test.describe('the due check runs on every dispatcher run and every watch, with no cron (Q3)', () => {
  const dispatcher = parse(readFileSync('.github/workflows/dispatcher.yml', 'utf8'));
  const coordinator = parse(readFileSync('.github/workflows/role-coordinator.yml', 'utf8'));

  test('the dispatcher runs it on every run but the Slack relay’s own', () => {
    const job = dispatcher.jobs['slack-due'];
    // #1163: only the dispatcher's allowed senders, so never the relay's.
    expect(String(job.if)).toBe(`contains(fromJSON('["JagpalSinghKooner","chesamel-bot[bot]","github-actions[bot]"]'), github.event.sender.login)`);
    expect(job.needs).toBeUndefined();
    expect(job.environment).toBe('agents');
    expect(job.permissions).toEqual({});
    const run = job.steps.find((s: { run?: string }) => s.run);
    expect(run.run).toBe('node .github/agents/slack-due.ts');
    expect(run.env).toEqual({ GITHUB_TOKEN: '${{ steps.token.outputs.token }}', SLACK_BOT_TOKEN: '${{ secrets.SLACK_BOT_TOKEN }}' });
  });

  test("the Coordinator's watch runs it too", () => {
    const job = coordinator.jobs['slack-due'];
    expect(String(job.if)).toBe("inputs.mode == 'watch'");
    const run = job.steps.find((s: { run?: string }) => s.run);
    expect(run.run).toBe('node .github/agents/slack-due.ts');
  });

  test('both share one concurrency group, so a reminder is never sent twice', () => {
    for (const job of [dispatcher.jobs['slack-due'], coordinator.jobs['slack-due']]) {
      expect(job.concurrency).toEqual({ group: 'slack-due', 'cancel-in-progress': false });
    }
  });

  test('both run as chesamel-bot, which wrote the record, on the map of Apps (ADR-0012 decision 6)', () => {
    expect(JOBS['dispatcher.yml:slack-due']).toBe('bot');
    expect(JOBS['role-coordinator.yml:slack-due']).toBe('bot');
  });

  test('no new cron: line in either workflow', () => {
    expect(dispatcher.on.schedule).toBeUndefined();
    expect(coordinator.on.schedule).toBeUndefined();
    for (const f of ['.github/workflows/dispatcher.yml', '.github/workflows/role-coordinator.yml']) expect(readFileSync(f, 'utf8')).not.toMatch(/^\s*-?\s*cron:/m);
  });
});
