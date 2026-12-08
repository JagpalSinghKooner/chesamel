// #939 (follow-up from #923; the Project Manager's answer, Q6 on #18): a round
// of questions for the Requester, or an Add something waiting for its reply,
// left unanswered gets one reminder after 24 hours and closes after 5 days
// with a note that they can post again, as a Request Summary does: plain
// calendar time, no `cron:` line. A late change's (#924) is dropped instead.
// From the pure rules in .github/agents/slack-remind.ts.

import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import {
  CLOSED_TEXT,
  DROPPED_TEXT,
  EXPIRED_MARK,
  DROPPED_MARK,
  HOUR_MS,
  REMINDED_MARK,
  dueStep,
  waitAnswered,
  waitDroppedComment,
  waitExpiredComment,
  waitReminder,
  waitRemindedComment,
  waitStarts,
} from '../.github/agents/slack-remind.ts';
import { mayStandIn, parseState, withState, type IntakeState, type SummaryItem } from '../.github/agents/slack-summary.ts';

const ITEMS: SummaryItem[] = [{ page: 'Home page', change: 'The hero heading reads "Built for growth".', same: 'Everything below the hero.' }];
const ASKED_AT = '2026-12-08T09:00:00.000Z';
const at = (hours: number) => new Date(Date.parse(ASKED_AT) + hours * HOUR_MS);
const question = (over: Partial<IntakeState> = {}): IntakeState => ({ stage: 'question', n: 0, items: [], at: ASKED_AT, rounds: 1, ...over });
const change = (over: Partial<IntakeState> = {}): IntakeState => ({ stage: 'change', n: 1, items: ITEMS, at: ASKED_AT, ...over });

test.describe('a round of questions or an Add something left unanswered (#939)', () => {
  for (const [name, s] of [
    ['a round of questions', question],
    ['an Add something', change],
  ] as const) {
    test(`${name}: one reminder after 24 hours, closed after 5 days, in calendar time`, () => {
      expect(dueStep(s(), at(23.9))).toMatchObject({ do: 'none' });
      expect(dueStep(s(), at(24))).toEqual({ do: 'remind' });
      const reminded = s({ reminded: at(24).toISOString() });
      expect(dueStep(reminded, at(48))).toMatchObject({ do: 'none' });
      expect(dueStep(reminded, at(119.9))).toMatchObject({ do: 'none' });
      expect(dueStep(reminded, at(120))).toEqual({ do: 'close' });
      // A reminder that never went out goes out first.
      expect(dueStep(s(), at(200))).toEqual({ do: 'remind' });
    });

    test(`${name} on a late change (#924) is dropped at 5 days, never the request`, () => {
      const late = s({ late: true, prior: { n: 1, items: ITEMS, by: 'Alex' }, reminded: at(24).toISOString() });
      expect(dueStep({ ...late, reminded: undefined }, at(24))).toEqual({ do: 'remind' });
      expect(dueStep(late, at(120))).toEqual({ do: 'drop' });
    });
  }

  test("the Project Manager's questions wait on GitHub, never reminded in Slack", () => {
    expect(dueStep(question({ stage: 'pm-question' }), at(500))).toMatchObject({ do: 'none' });
  });

  test('a question or Add something with no time (from before #939) is never reminded or closed', () => {
    const { at: _q, ...oldQuestion } = question();
    const { at: _c, ...oldChange } = change();
    expect(dueStep(oldQuestion, at(500))).toMatchObject({ do: 'none' });
    expect(dueStep(oldChange, at(500))).toMatchObject({ do: 'none' });
  });

  test('the wait starts when asked: a fresh time and no reminder carried over from the summary', () => {
    const now = at(30);
    expect(waitStarts(now)).toEqual({ at: now.toISOString(), reminded: undefined });
    const summary: IntakeState = { stage: 'summary', n: 1, items: ITEMS, at: ASKED_AT, reminded: at(24).toISOString() };
    const pressed: IntakeState = { ...summary, stage: 'change', ...waitStarts(now) };
    const back = parseState(withState('Body', pressed))!;
    expect(back.at).toBe(now.toISOString());
    expect(back.reminded).toBeUndefined();
    expect(dueStep(back, at(53.9))).toMatchObject({ do: 'none' });
    expect(dueStep(back, at(54))).toEqual({ do: 'remind' });
  });

  test('an answer stops the clock, so a slow or stopped intake never reminds or closes someone who answered', () => {
    for (const s of [question({ reminded: at(24).toISOString() }), change()]) {
      const stopped = waitAnswered(s)!;
      expect(stopped.stage).toBe(s.stage);
      const back = parseState(withState('Body', stopped))!;
      expect(back.at).toBeUndefined();
      expect(back.reminded).toBeUndefined();
      expect(dueStep(back, at(500))).toMatchObject({ do: 'none' });
    }
    // Nothing to stop on a summary (its typed reply is judged instead), nor on a clock already stopped.
    expect(waitAnswered({ stage: 'summary', n: 1, items: ITEMS, at: ASKED_AT })).toBeNull();
    expect(waitAnswered(waitAnswered(change()))).toBeNull();
    expect(waitAnswered(null)).toBeNull();
    expect(readFileSync('.github/agents/slack-receive.ts', 'utf8')).toMatch(/step\.restart && waitAnswered\(state\)/);
  });

  test("a question's reminder lets no stand-in answer: only a summary's does (decision 26)", () => {
    const people = [{ slack: 'U0PM', kind: 'Project Manager' }];
    expect(mayStandIn({ user: 'U0PM', requester: 'U0REQ', state: question({ reminded: at(24).toISOString() }), people })).toBe(false);
  });

  test('the reminders say what is waiting and when it closes, or is dropped on a late change', () => {
    const q = waitReminder('question', false);
    expect(q).toContain('questions above');
    expect(q).toContain('closes 5 days after');
    const c = waitReminder('change', false);
    expect(c).toContain('add or change');
    expect(c).toContain("That's everything, start");
    expect(c).toContain('closes 5 days after');
    for (const stage of ['question', 'change'] as const) {
      const late = waitReminder(stage, true);
      expect(late).toContain('dropped 5 days after');
      expect(late).toContain('carries on');
      expect(late).not.toContain('closes');
      expect(late).not.toContain('@');
    }
  });

  test('the close and the drop reuse the thread notes that say they can post again', () => {
    expect(CLOSED_TEXT).toContain('post it again');
    expect(DROPPED_TEXT).toContain('post the change again');
  });

  test("the record's comments carry the same markers as a summary's", () => {
    const q = question({ rounds: 2 });
    expect(waitRemindedComment(q).startsWith(REMINDED_MARK)).toBe(true);
    expect(waitRemindedComment(q)).toContain('round 2');
    expect(waitRemindedComment(change())).toContain('Add something');
    expect(waitExpiredComment(q).startsWith(EXPIRED_MARK)).toBe(true);
    expect(waitExpiredComment(q)).toContain('not planned');
    const late = change({ n: 2, late: true, prior: { n: 1, items: ITEMS } });
    expect(waitDroppedComment(late).startsWith(DROPPED_MARK)).toBe(true);
    expect(waitDroppedComment(late)).toContain('keeps Request Summary 1');
  });

  test('the intake starts the clock on a round of questions, and Add something on its reply', () => {
    expect(readFileSync('.github/agents/coordinator-apply.ts', 'utf8')).toMatch(/stage: plan\.audience === 'requester' \? 'question' : 'pm-question'[^\n]*plan\.audience === 'requester' \? waitStarts\(\) : \{\}/);
    expect(readFileSync('.github/agents/slack-receive.ts', 'utf8')).toMatch(/stage: 'change'[^\n]*\.\.\.waitStarts\(\)/);
  });

  test('slack-due sends the right reminder and comments for each wait', () => {
    const due = readFileSync('.github/agents/slack-due.ts', 'utf8');
    for (const f of ['waitReminder', 'waitRemindedComment', 'waitExpiredComment', 'waitDroppedComment']) expect(due).toContain(f);
  });
});
