// #932 (follow-up from #921; the Project Manager's answer, Q3, 8 Dec 2026):
// once a Request Summary is replaced, confirmed or cancelled, chat.update
// takes its buttons off, so nobody presses a stale one. The state keeps the
// Slack `ts` of each message carrying the current summary's buttons (the
// summary and its 24-hour reminder); slack-buttons.ts takes them off.

import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { carried, parseState, summaryMessage, withState, withoutButtons, type IntakeState, type SummaryItem } from '../.github/agents/slack-summary.ts';
import { reminderMessage } from '../.github/agents/slack-remind.ts';
import { updateSlack } from '../.github/agents/slack.ts';
import { takeButtonsOff, withButtonPost } from '../.github/agents/slack-buttons.ts';

const ITEMS: SummaryItem[] = [{ page: 'Home page', change: 'The hero heading reads "Built for growth".', same: 'Everything below the hero.' }];
const state = (over: Partial<IntakeState> = {}): IntakeState => ({ stage: 'summary', n: 2, items: ITEMS, ...over });
const here = { channel: 'C0WEBCONTENT', thread: '1765100000.000100' };

/** A fake Slack Web API: records each call, answers `ok` (or the error given). */
function fakeSlack(error?: string) {
  const calls: { method: string; body: Record<string, unknown> }[] = [];
  const fetchImpl = async (url: string, init: { body: string }) => {
    calls.push({ method: url.split('/').pop()!, body: JSON.parse(init.body) });
    return { status: 200, headers: { get: () => null }, json: async () => (error ? { ok: false, error } : { ok: true }) };
  };
  return { calls, fetchImpl };
}

test.describe('the state keeps where the buttons are (#932)', () => {
  test('a summary and its reminder round-trip through the issue body', () => {
    const s = state({ buttons: [{ ts: '1765100100.000200' }, { ts: '1765190000.000300', reminder: true }] });
    expect(parseState(withState('Body', s))).toEqual(s);
  });

  test('a bad `buttons` makes the state unreadable', () => {
    for (const buttons of ['x', [{}], [{ ts: 5 }], [{ ts: '1.2', reminder: 'yes' }]]) {
      expect(parseState(withState('Body', { ...state(), buttons } as unknown as IntakeState))).toBeNull();
    }
  });

  test('a new summary, question or confirmation never carries the old buttons', () => {
    expect(carried(state({ buttons: [{ ts: '1765100100.000200' }] }))).not.toHaveProperty('buttons');
  });
});

test.describe('the message with its buttons taken off (#932)', () => {
  test('the summary keeps every line and loses only its buttons', () => {
    const m = summaryMessage(42, 2, ITEMS);
    const off = withoutButtons(m);
    expect(off.text).toBe(m.text);
    expect(off.blocks).toEqual(m.blocks.filter((b) => (b as { type: string }).type !== 'actions'));
    expect(off.blocks.some((b) => (b as { type: string }).type === 'actions')).toBe(false);
    expect(off.blocks).toHaveLength(m.blocks.length - 1);
  });

  test('chat.update edits the message in place', async () => {
    const slack = fakeSlack();
    await updateSlack({ channel: here.channel, ts: '1765100100.000200', text: 'Hi', blocks: [] }, 'xoxb-test', slack.fetchImpl as never);
    expect(slack.calls).toEqual([{ method: 'chat.update', body: { channel: here.channel, ts: '1765100100.000200', text: 'Hi', blocks: [] } }]);
  });
});

test.describe('takeButtonsOff (#932)', () => {
  test("edits the summary and its reminder, each as it was posted, without the buttons", async () => {
    const slack = fakeSlack();
    const s = state({ buttons: [{ ts: '1765100100.000200' }, { ts: '1765190000.000300', reminder: true }] });
    const done = await takeButtonsOff({ ...here, issue: 42, state: s, token: 'xoxb-test', fetchImpl: slack.fetchImpl as never });
    expect(done).toBe(2);
    expect(slack.calls.map((c) => c.method)).toEqual(['chat.update', 'chat.update']);
    expect(slack.calls[0].body).toEqual({ channel: here.channel, ts: '1765100100.000200', ...withoutButtons(summaryMessage(42, 2, ITEMS)) });
    expect(slack.calls[1].body).toEqual({ channel: here.channel, ts: '1765190000.000300', ...withoutButtons(reminderMessage(42, 2, ITEMS)) });
  });

  test('nothing to do with no state, or a summary posted before #932', async () => {
    const slack = fakeSlack();
    expect(await takeButtonsOff({ ...here, issue: 42, state: null, token: 'xoxb-test', fetchImpl: slack.fetchImpl as never })).toBe(0);
    expect(await takeButtonsOff({ ...here, issue: 42, state: state(), token: 'xoxb-test', fetchImpl: slack.fetchImpl as never })).toBe(0);
    expect(slack.calls).toEqual([]);
  });

  test("a Slack error is logged, never a stop: the request's own work is done", async () => {
    const slack = fakeSlack('message_not_found');
    const s = state({ buttons: [{ ts: '1765100100.000200' }] });
    expect(await takeButtonsOff({ ...here, issue: 42, state: s, token: 'xoxb-test', fetchImpl: slack.fetchImpl as never })).toBe(0);
  });
});

test.describe('recording a new summary or reminder reads the issue again (#932, review)', () => {
  const posted = { ts: '1765100100.000200' };

  test('the latest state, still waiting on that summary, gets the message added', () => {
    const body = withState('Body', state({ posted: ['U0LISTED001'] }));
    expect(parseState(withButtonPost(body, 2, posted))).toEqual(state({ posted: ['U0LISTED001'], buttons: [posted] }));
    const reminder = { ts: '1765190000.000300', reminder: true as const };
    expect(parseState(withButtonPost(withButtonPost(body, 2, posted)!, 2, reminder))?.buttons).toEqual([posted, reminder]);
  });

  test("Add something pressed meanwhile keeps the summary's buttons (Confirm and Cancel still work)", () => {
    expect(parseState(withButtonPost(withState('Body', state({ stage: 'change' })), 2, posted))?.buttons).toEqual([posted]);
  });

  test('a state already moved on (confirmed, cancelled, a newer summary) is left alone: null', () => {
    expect(withButtonPost(withState('Body', state({ stage: 'confirmed' })), 2, posted)).toBeNull();
    expect(withButtonPost(withState('Body', state({ stage: 'cancelled' })), 2, posted)).toBeNull();
    expect(withButtonPost(withState('Body', state({ n: 3 })), 2, posted)).toBeNull();
    expect(withButtonPost('No state', 2, posted)).toBeNull();
  });
});

test.describe('every place a summary is replaced, confirmed, cancelled or closed takes its buttons off (#932)', () => {
  const src = (f: string) => readFileSync(`.github/agents/${f}`, 'utf8');

  test('the summary and the reminder record their ts', () => {
    expect(src('coordinator-apply.ts')).toMatch(/recordButtons\(\{[^}]*post: \{ ts: posted \}/);
    expect(src('slack-due.ts')).toMatch(/recordButtons\(\{[^}]*post: \{ ts, reminder: true \}/);
  });

  test('a new summary or question, a confirm, a cancel, a cancelled late change (#944), the 5-day close and a dropped late change call takeButtonsOff', () => {
    expect(src('coordinator-apply.ts').match(/takeButtonsOff\(/g)?.length).toBe(2);
    expect(src('slack-receive.ts').match(/takeButtonsOff\(/g)?.length).toBe(3);
    expect(src('slack-due.ts').match(/takeButtonsOff\(/g)?.length).toBe(2);
  });
});
