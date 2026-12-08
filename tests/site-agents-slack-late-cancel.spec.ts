// #944 (follow-up of #924; the Project Manager's answer, Q8 on ADR-0016 PR
// #959): Cancel request, or a typed "cancel", while a late change waits drops
// only that change; the request carries on with the Request Summary confirmed
// before it. From the pure rules in .github/agents/slack-remind.ts.

import { test, expect } from '@playwright/test';
import { parseState, stateSection, withState, type IntakeState, type SummaryItem } from '../.github/agents/slack-summary.ts';
import { ALREADY_DROPPED_TEXT, CANCELLED_CHANGE_MARK, cancelStep, cancelledChangeComment, cancelledChangeReply, dropLate } from '../.github/agents/slack-remind.ts';

const ITEMS: SummaryItem[] = [{ page: 'Home page', change: 'The hero heading reads "Built for growth".', same: 'Everything below the hero.' }];
const MORE: SummaryItem[] = [...ITEMS, { page: 'Home page', change: 'The hero heading is highlighted green.', same: 'Everything below the hero.' }];
const late = (over: Partial<IntakeState> = {}): IntakeState => ({ stage: 'summary', n: 2, items: MORE, late: true, prior: { n: 1, items: ITEMS, by: 'Alex' }, strict: ['design'], ...over });

test.describe('Cancel on a late change drops only the change (#944)', () => {
  test('a late change waiting for its buttons, its question or its Add something drops only the change', () => {
    for (const stage of ['summary', 'question', 'pm-question', 'change'] as const) expect(cancelStep(late({ stage }))).toBe('drop-change');
  });

  test('anything else cancels the whole request, as decision 13 says', () => {
    expect(cancelStep(null)).toBe('cancel');
    expect(cancelStep({ stage: 'summary', n: 1, items: ITEMS })).toBe('cancel');
    expect(cancelStep({ stage: 'confirmed', n: 1, items: ITEMS })).toBe('cancel');
    // Once That's everything, start is pressed on the late change, it is part of the request.
    expect(cancelStep(late({ stage: 'confirmed' }))).toBe('cancel');
    // A late flag with nothing confirmed before it can't be put back.
    expect(cancelStep(late({ prior: undefined }))).toBe('cancel');
  });

  test('dropped, the request is confirmed again with the summary before it; a second cancel then cancels the request', () => {
    const back = dropLate(late({ posted: ['U0COLLEAG01'] }));
    expect(back).toEqual({ stage: 'confirmed', n: 2, items: ITEMS, confirmedN: 1, by: 'Alex', posted: ['U0COLLEAG01'], strict: ['design'] });
    expect(parseState(withState('Body', back))).toEqual(back);
    expect(stateSection(back)).toContain('Request Summary 1, confirmed by Alex');
    expect(cancelStep(back)).toBe('cancel');
  });

  test("the dropped summary's own Cancel button, pressed again, never cancels the request", () => {
    const back = dropLate(late());
    expect(cancelStep(back, 2)).toBe('already-dropped');
    expect(cancelStep(back, 1)).toBe('cancel');
    expect(cancelStep(back, null)).toBe('cancel');
    expect(ALREADY_DROPPED_TEXT).toContain('carries on');
    // A summary confirmed with no drop before it: its Cancel button cancels, as decision 13 says.
    expect(cancelStep({ stage: 'confirmed', n: 3, items: MORE }, 3)).toBe('cancel');
  });

  test('a Needs changes still waiting for its reply survives the drop', () => {
    const changes = { pr: 501, sha: 'abc1234' };
    expect(dropLate(late({ changes })).changes).toEqual(changes);
  });

  test('the record says only the change was cancelled, and who did it', () => {
    const c = cancelledChangeComment(2, 1, 'Alex', null);
    expect(c.startsWith(CANCELLED_CHANGE_MARK)).toBe(true);
    expect(c).toContain('Request Summary 2');
    expect(c).toContain('keeps Request Summary 1');
    expect(c).toContain('Alex');
    expect(cancelledChangeComment(2, 1, 'Sam', 'Alex')).toContain('Sam, standing in for Alex');
    expect(cancelledChangeComment(2, 1, 'Alex', null)).not.toContain('@');
  });

  test("a Project Manager's question the change asked is told it no longer waits", () => {
    expect(cancelledChangeComment(2, 1, 'Alex', null, 'JagpalSinghKooner')).toContain('@JagpalSinghKooner');
  });

  test('the thread says the rest carries on, naming a stand-in', () => {
    expect(cancelledChangeReply(null)).toBe('Cancelled that change. The rest of the request carries on as confirmed before.');
    expect(cancelledChangeReply({ by: 'Sam', for: 'Alex' })).toBe('Cancelled by Sam, standing in for Alex. That change is dropped; the rest of the request carries on as confirmed before.');
  });
});
