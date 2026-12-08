// #941 (follow-up from #923; the Project Manager's answer, Q7, 8 Dec 2026):
// a listed person who presses a Request Summary button before they may stand
// in gets a private note, "Only <first name> can confirm this for now; you can
// stand in after the 24-hour reminder." Before, threadStep() ignored the click
// silently. The Project Manager may press at any time (decision 32, #963), so
// once #963's mayStandIn() lets them, they never reach this note.

import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { ACTION, actionValue, threadStep, tooEarlyText, type IntakeState, type SummaryItem } from '../.github/agents/slack-summary.ts';

const REQUESTER = 'U0REQUESTER';
const LISTED = 'U0LISTED001';
const STRANGER = 'U0STRANGER1';
const PEOPLE = [
  { slack: REQUESTER, kind: 'Employee' },
  { slack: LISTED, kind: 'Employee' },
];
const ITEMS: SummaryItem[] = [{ page: 'Home page', change: 'The hero heading reads "Built for growth".', same: 'Everything below the hero.' }];
const state = (over: Partial<IntakeState> = {}): IntakeState => ({ stage: 'summary', n: 1, items: ITEMS, at: '2026-12-08T09:00:00.000Z', ...over });
const click = (kind: keyof typeof ACTION, n = 1, issue = 42) => ({ id: ACTION[kind], value: actionValue(issue, n) });
const step = (over: Partial<Parameters<typeof threadStep>[0]> = {}) =>
  threadStep({ issue: 42, open: true, requester: REQUESTER, user: LISTED, state: state(), labels: ['slack-request'], text: '', people: PEOPLE, ...over });

test.describe('a press before the 24-hour reminder (#941)', () => {
  test('the note, word for word', () => {
    expect(tooEarlyText('Sam')).toBe('Only Sam can confirm this for now; you can stand in after the 24-hour reminder.');
  });

  test("a listed person's press on any of the three buttons gets the private note", () => {
    for (const kind of ['confirm', 'change', 'cancel'] as const) expect(step({ action: click(kind) })).toEqual({ do: 'too-early' });
  });

  test('also once they have posted in the thread', () => {
    expect(step({ action: click('confirm'), state: state({ posted: [LISTED] }) })).toEqual({ do: 'too-early' });
  });

  test("no note after the Requester's Add something: no reminder ever comes there, so the note's promise would be false", () => {
    expect(step({ action: click('confirm'), state: state({ stage: 'change' }) }).do).toBe('ignore');
  });

  test("someone not in people.json, a typed reply, an older summary's or another request's button: no note", () => {
    expect(step({ user: STRANGER, action: click('confirm') }).do).toBe('ignore');
    expect(step({ action: click('confirm', 0) }).do).toBe('ignore');
    expect(step({ action: click('confirm', 1, 43) }).do).toBe('ignore');
    expect(step({ action: { id: 'something_else', value: '42:1' } }).do).toBe('ignore');
    expect(step({ text: 'cancel' }).do).not.toBe('too-early');
  });

  test('a confirmed, cancelled or closed request gets no note: its buttons are stale', () => {
    for (const stage of ['confirmed', 'cancelled', 'expired', 'question', 'pm-question'] as const) expect(step({ action: click('confirm'), state: state({ stage }) }).do).toBe('ignore');
  });
});

test.describe('after the reminder (#941 leaves #923 as it was)', () => {
  test('someone listed who has posted stands in', () => {
    expect(step({ action: click('confirm'), state: state({ reminded: '2026-12-09T09:00:00.000Z', posted: [LISTED] }) })).toEqual({ do: 'confirm', n: 1, standIn: true });
  });

  test("the Requester's own press is unchanged", () => {
    expect(step({ user: REQUESTER, action: click('confirm') })).toEqual({ do: 'confirm', n: 1 });
  });
});

test('slack-receive.ts sends the note privately, naming the Requester', () => {
  const src = readFileSync('.github/agents/slack-receive.ts', 'utf8');
  expect(src).toMatch(/case 'too-early':[\s\S]*?postPrivately\(\{ \.\.\.here, user: p\.slack\.user, text: tooEarlyText\(record\.name\) \}, slackToken\)/);
});
