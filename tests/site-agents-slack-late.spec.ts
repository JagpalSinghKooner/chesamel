// #924 (part (e) of #18; ADR-0016 decisions 13 and 23 to 25): late changes,
// stricter changes and additions by others, from the pure rules in
// .github/agents/slack-summary.ts, slack-split.ts, slack-intake.ts,
// slack-remind.ts and coordinator-rules.ts.

import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import {
  ACTION,
  REPLY,
  actionValue,
  additionText,
  carried,
  parseState,
  stateSection,
  threadStep,
  withState,
  type IntakeState,
  type SummaryItem,
} from '../.github/agents/slack-summary.ts';
import { gateOf, lateOpenedText, latePlan, liveRequest, rewrittenComment, stricter } from '../.github/agents/slack-split.ts';
import { intakeProblems } from '../.github/agents/slack-intake.ts';
import { DROPPED_MARK, DROPPED_TEXT, HOUR_MS, dropLate, droppedComment, dueStep } from '../.github/agents/slack-remind.ts';
import { MARK, coordinatorMode, parseOutput } from '../.github/agents/coordinator-rules.ts';
import { SLACK_REQUEST, SLACK_REQUEST_AUTHOR } from '../.github/agents/engine.ts';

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
const MORE: SummaryItem[] = [...ITEMS, { page: 'Home page', change: 'The hero heading is highlighted green.', same: 'Everything below the hero.' }];
const POSTED_AT = '2026-12-08T09:00:00.000Z';
const at = (hours: number) => new Date(Date.parse(POSTED_AT) + hours * HOUR_MS);
const state = (over: Partial<IntakeState> = {}): IntakeState => ({ stage: 'summary', n: 1, items: ITEMS, at: POSTED_AT, ...over });
const confirmed = (over: Partial<IntakeState> = {}) => state({ stage: 'confirmed', by: 'Alex', ...over });
const step = (over: Partial<Parameters<typeof threadStep>[0]> = {}) =>
  threadStep({ issue: 42, open: true, requester: REQUESTER, user: REQUESTER, state: confirmed(), labels: [SLACK_REQUEST], text: 'and highlight it green', people: PEOPLE, split: true, ...over });
const slackIssue = (over: Partial<Parameters<typeof coordinatorMode>[0]> = {}) => ({ author: SLACK_REQUEST_AUTHOR, labels: [SLACK_REQUEST], open: true, slackRequester: true, ...over });

test.describe('a later reply is judged by the Coordinator (decisions 23 and 25)', () => {
  test("the Requester's reply on a request with Role tickets is judged", () => {
    expect(step()).toEqual({ do: 'copy', restart: true, judge: true });
  });

  test('confirmed but not split yet: only copied, as before', () => {
    expect(step({ split: false })).toEqual({ do: 'copy', restart: false });
  });

  test("any listed person's reply on a request with Role tickets is judged, and they are noted as having posted", () => {
    expect(step({ user: COLLEAGUE })).toEqual({ do: 'copy', restart: true, judge: true, posted: true });
    expect(step({ user: COLLEAGUE, state: confirmed({ posted: [COLLEAGUE] }) })).toEqual({ do: 'copy', restart: true, judge: true });
    expect(step({ user: PM })).toEqual({ do: 'copy', restart: true, judge: true, posted: true });
  });

  test("someone else's addition to a summary waiting for its buttons is judged (decision 25)", () => {
    expect(step({ user: COLLEAGUE, state: state(), split: false })).toEqual({ do: 'copy', restart: true, judge: true, posted: true });
    // #961 (folds in #946): the Requester's own typed reply there is judged too.
    expect(step({ state: state(), split: false })).toEqual({ do: 'copy', restart: true, judge: true });
  });

  test('never a stranger, a click, or a typed cancel', () => {
    expect(step({ user: STRANGER })).toMatchObject({ do: 'ignore' });
    expect(step({ action: { id: ACTION.confirm, value: actionValue(42, 1) } })).toEqual({ do: 'reply', text: REPLY.alreadyConfirmed });
    expect(step({ text: 'cancel' })).toEqual({ do: 'cancel' });
    expect(step({ user: COLLEAGUE, text: 'cancel' })).toEqual({ do: 'posted' });
  });

  test('a cancelled request judges nothing', () => {
    expect(step({ state: confirmed({ stage: 'cancelled' }) })).toMatchObject({ do: 'copy', restart: false });
  });

  test('the intake runs again on a judged reply though the request has Role tickets', () => {
    expect(coordinatorMode(slackIssue({ slackStage: 'confirmed', slackJudge: true }), [{ open: true }])).toBe('intake');
    expect(coordinatorMode(slackIssue({ slackStage: 'confirmed', slackJudge: true }), [{ open: false }])).toBe('intake');
    expect(coordinatorMode(slackIssue({ slackStage: 'cancelled', slackJudge: true }), [{ open: true }])).toBeNull();
    // A Slack record nobody listed wrote, or one closed, never starts.
    expect(coordinatorMode(slackIssue({ slackStage: 'confirmed', slackJudge: true, slackRequester: false }), [{ open: true }])).toBeNull();
    expect(coordinatorMode(slackIssue({ slackStage: 'confirmed', slackJudge: true, open: false }), [{ open: false }])).toBe('check');
  });

  test('a late change runs the intake for its question, Change something and summary, then splits once confirmed', () => {
    for (const slackStage of ['question', 'pm-question', 'change', 'summary']) {
      expect(coordinatorMode(slackIssue({ slackStage, slackLate: true }), [{ open: true }]), slackStage).toBe('intake');
    }
    expect(coordinatorMode(slackIssue({ slackStage: 'confirmed', slackLate: true }), [{ open: true }])).toBe('split');
    // Without a late change, nothing changes: running children, then the whole-request check.
    expect(coordinatorMode(slackIssue({ slackStage: 'confirmed' }), [{ open: true }])).toBeNull();
    expect(coordinatorMode(slackIssue({ slackStage: 'confirmed' }), [{ open: false }])).toBe('check');
  });
});

test.describe("the Coordinator's judgement: addition, unrelated or none", () => {
  const judged = (over: Record<string, unknown> = {}) => intakeProblems({ request: true, channels: ['web-content'], addition: 'addition', requestSummary: MORE, ...over }, { judging: true });

  test('an addition carries exactly one next step; why is optional, nothing moves', () => {
    expect(judged()).toEqual([]);
    expect(judged({ requestSummary: undefined, round: { audience: 'requester', questions: [{ text: 'Which green, light or dark?', recommended: 'Dark green.' }] } })).toEqual([]);
    expect(judged({ requestSummary: undefined })).toContain('an addition carries exactly one of intake.round and intake.requestSummary');
  });

  test('unrelated and none carry no next step', () => {
    expect(judged({ addition: 'unrelated', requestSummary: undefined })).toEqual([]);
    expect(judged({ addition: 'none', requestSummary: undefined })).toEqual([]);
    expect(judged({ addition: 'none' })).toContain('none: no intake.round or intake.requestSummary');
  });

  test('judging needs the addition field; any other intake refuses it', () => {
    expect(judged({ addition: undefined }).join()).toContain('intake.addition must be one of addition, unrelated, none');
    expect(judged({ request: false, channels: [], requestSummary: undefined, addition: 'none' })).toContain('judging a later reply, intake.request stays true: it is the same request');
    expect(intakeProblems({ request: true, channels: ['web-content'], why: 'Words.', requestSummary: ITEMS, addition: 'addition' })).toContain('intake.addition is only for judging a later reply (#924)');
  });

  test('parseOutput passes judging through', () => {
    const raw = JSON.stringify({ action: 'intake', summary: 'Thanks only.', tickets: [], intake: { request: true, channels: ['web-content'], addition: 'none' } });
    expect(parseOutput(raw, 'intake', [], { judging: true }).ok).toBe(true);
    expect(parseOutput(raw, 'intake', []).ok).toBe(false);
  });

  test('the schema the model gets lists the three answers', () => {
    const schema = JSON.parse(readFileSync('.github/agents/coordinator-output.schema.json', 'utf8'));
    expect(schema.properties.intake.properties.addition.enum).toEqual(['addition', 'unrelated', 'none']);
  });

  test('something unrelated gets the words of decision 23; another person is named for the Requester', () => {
    expect(REPLY.newRequest).toBe('Please post that as a new request');
    expect(additionText('Sam', 'Alex')).toBe("Sam added to this request, so here's a revised summary. Alex, please press That's everything, start, or Add something.");
    expect(MARK.unrelated).not.toBe(MARK.noChange);
  });

  test("the run rules tell the Coordinator how to judge", () => {
    const rules = readFileSync('.github/agents/run-coordinator.md', 'utf8');
    expect(rules).toContain('**A later reply** (#924');
    expect(rules).toContain('Please post that as a new request');
    expect(rules).toContain('**A late change** (#924');
  });
});

test.describe('the state keeps a late change (decision 23) and what made it stricter (decision 24)', () => {
  const late = state({ n: 2, items: MORE, late: true, prior: { n: 1, items: ITEMS, by: 'Alex' }, strict: ['design'], judge: COLLEAGUE, confirmedN: 1 });

  test('round-trips through the issue body', () => {
    expect(parseState(withState('Body', late))).toEqual(late);
  });

  test('a bad late field is no state', () => {
    expect(parseState(withState('Body', { ...late, strict: ['content'] }))).toBeNull();
    expect(parseState(withState('Body', { ...late, prior: { n: 0, items: ITEMS } }))).toBeNull();
    expect(parseState(withState('Body', { ...late, late: false as unknown as true }))).toBeNull();
  });

  test('a new summary or question carries the late change and the stricter rule, never who is judged', () => {
    expect(carried(late)).toEqual({ late: true, prior: { n: 1, items: ITEMS, by: 'Alex' }, strict: ['design'] });
  });

  test('the record says it is a late change', () => {
    expect(stateSection(late)).toContain('a late change to a request already split into Role tickets');
  });
});

test.describe('the split of a confirmed late change: rewrite, or add (decision 23)', () => {
  const child = (number: number, labels: string[] = ['ready-for-agent'], open = true) => ({ number, open, labels });

  test('before work starts: the tickets are rewritten', () => {
    expect(latePlan([child(50), child(51, ['ready-for-agent', 'needs-info'])])).toEqual({ do: 'rewrite', close: [50, 51] });
  });

  test('while a ticket is built: new tickets, blocked by the running one', () => {
    expect(latePlan([child(50, ['in-progress']), child(51)])).toEqual({ do: 'add', blockers: [50], waiting: [51] });
    expect(latePlan([child(50, ['needs-human']), child(51, [], false)])).toEqual({ do: 'add', blockers: [50], waiting: [] });
  });

  test('after it is live: new tickets in the reopened request, nothing to wait for', () => {
    expect(latePlan([child(50, [], false), child(51, [], false)])).toEqual({ do: 'add', blockers: [], waiting: [] });
  });

  test('a rewritten ticket names its replacements', () => {
    expect(rewrittenComment(42, 2, [60, 61])).toContain('#60, #61 take its place');
  });

  test("the thread hears what happened", () => {
    const go = gateOf(['content'], 'web-content');
    expect(lateOpenedText({ count: 2, plan: { do: 'rewrite', close: [50] }, gate: go, stricter: false })).toBe(
      "Nothing had started yet, so the work was rewritten to match: it is now 2 pieces of work. You'll hear here when it's ready to look at.",
    );
    expect(lateOpenedText({ count: 1, plan: { do: 'add', blockers: [50], waiting: [] }, gate: go, stricter: false })).toBe(
      "The change is now one piece of work more in this request, which starts once the work already under way is done. You'll hear here when it's ready to look at.",
    );
  });
});

test.describe('a stricter change waits for the Project Manager from then on (decision 24)', () => {
  test('a content request that becomes a design change waits, and the thread says why', () => {
    const before = gateOf([], 'web-content');
    const gate = gateOf(['content', 'design'], 'web-content');
    expect(gate).toEqual({ start: false, why: ['design'] });
    expect(stricter(gate, before)).toBe(true);
    const text = lateOpenedText({ count: 1, plan: { do: 'add', blockers: [], waiting: [51] }, gate, stricter: true });
    expect(text).toContain('It changes the design');
    expect(text).toContain("from now on this request waits for the Project Manager's go-ahead");
  });

  test('once stricter, a later content-only change still waits', () => {
    expect(gateOf(['content'], 'web-content', ['design'])).toEqual({ start: false, why: ['design'] });
    expect(stricter(gateOf(['content'], 'web-content', ['design']), gateOf([], 'web-content', ['design']))).toBe(false);
  });

  test('a request already in #web-design is never stricter than before', () => {
    expect(stricter(gateOf(['design'], 'web-design'), gateOf([], 'web-design'))).toBe(false);
  });
});

test.describe('a late change unanswered for 5 days is dropped, never the request (decision 22)', () => {
  const late = state({ n: 2, items: MORE, late: true, prior: { n: 1, items: ITEMS, by: 'Alex' }, reminded: at(24).toISOString(), posted: [COLLEAGUE], strict: ['design'] });

  test('reminded at 24 hours as any summary; dropped at 5 days', () => {
    expect(dueStep({ ...late, reminded: undefined }, at(24))).toEqual({ do: 'remind' });
    expect(dueStep(late, at(120))).toEqual({ do: 'drop' });
    expect(dueStep({ ...late, late: undefined, prior: undefined }, at(120))).toEqual({ do: 'close' });
  });

  test('dropping keeps the summary confirmed before it; the dropped one\'s buttons never match a new one', () => {
    const back = dropLate(late);
    expect(back).toEqual({ stage: 'confirmed', n: 2, items: ITEMS, confirmedN: 1, by: 'Alex', posted: [COLLEAGUE], strict: ['design'] });
    expect(stateSection(back)).toContain('Request Summary 1, confirmed by Alex');
    expect(parseState(withState('Body', back))).toEqual(back);
  });

  test('the thread and the record say only the change was dropped', () => {
    expect(DROPPED_TEXT).toContain('5 days');
    expect(DROPPED_TEXT).toContain('carries on');
    expect(droppedComment(2, 1).startsWith(DROPPED_MARK)).toBe(true);
    expect(droppedComment(2, 1)).toContain('keeps Request Summary 1');
  });
});

test.describe('a request whose work is live takes a later change (decision 23)', () => {
  const body = withState('Body', confirmed());

  test('closed as completed with its state: live', () => {
    expect(liveRequest({ state: 'closed', state_reason: 'completed', body })).toBe(true);
  });

  test('open, closed as not planned, cancelled or expired: not live', () => {
    expect(liveRequest({ state: 'open', state_reason: null, body })).toBe(false);
    expect(liveRequest({ state: 'closed', state_reason: 'not_planned', body })).toBe(false);
    expect(liveRequest({ state: 'closed', state_reason: 'completed', body: withState('Body', confirmed({ stage: 'cancelled' })) })).toBe(false);
    expect(liveRequest({ state: 'closed', state_reason: 'completed', body: 'No state' })).toBe(false);
  });
});
