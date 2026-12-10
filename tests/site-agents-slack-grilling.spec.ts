// #961 (ADR-0016 decisions 27 to 30, Pre-settled Q35 to Q37): a Slack request
// grilled as a conversation. Rounds of at most 3 plain numbered questions,
// each with its recommended answer, at most 4 rounds before it goes to the
// Project Manager; then "Here's what I'll do" and "Is that everything before
// I start?" with That's everything, start, Add something and Cancel request.
// Every answer is kept in the request's Request Summary and each ticket's head.
// Pure rules from slack-summary.ts, slack-intake.ts, slack-remind.ts and
// slack-split.ts, run on fixtures.

import { test, expect } from '@playwright/test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  ACTION,
  BUTTON_TEXT,
  EVERYTHING_ASK,
  REPLY,
  ROUNDS_CAP,
  ROUND_MAX,
  additionText,
  actionValue,
  parseState,
  roundComment,
  roundMessage,
  standInText,
  stateSection,
  summaryMessage,
  threadStep,
  withState,
  type IntakeState,
  type SummaryItem,
} from '../.github/agents/slack-summary.ts';
import { intakeProblems, parseChannels, requestBody, roundPlan } from '../.github/agents/slack-intake.ts';
import { REMINDER_HEAD, reminderMessage } from '../.github/agents/slack-remind.ts';
import { slackChildHead } from '../.github/agents/slack-split.ts';
import { parseOutput } from '../.github/agents/coordinator-rules.ts';

const CHANNELS = parseChannels(readFileSync('.github/policy/channels.json', 'utf8'));
const id = (name: string) => CHANNELS.find((c) => c.name === name)!.id;
const REQUESTER = 'U0CQALB9XJM';
const ITEMS: SummaryItem[] = [{ page: 'Home page', change: 'The hero heading reads "Built for growth".', same: 'The picture and the button.' }];
const WHY = 'Changing the words on a page is a content change, so it stays in #web-content.';
const base = { request: true, channels: ['web-content'], why: WHY };
const Q = (text: string, recommended = 'The home page.') => ({ text, recommended });
const state = (over: Partial<IntakeState> = {}): IntakeState => ({ stage: 'summary', n: 1, items: ITEMS, ...over });
const step = (over: Partial<Parameters<typeof threadStep>[0]> = {}) =>
  threadStep({ issue: 42, open: true, requester: REQUESTER, user: REQUESTER, state: state(), labels: ['slack-request'], text: 'hello', ...over });

test.describe('a round of questions (decision 27, Q18)', () => {
  test('a request carries exactly one next step: a round of 1 to 3 questions, each with its recommended answer, or the Request Summary', () => {
    expect(ROUND_MAX).toBe(3);
    expect(intakeProblems({ ...base, round: { audience: 'requester', questions: [Q('Which page is the heading on?')] } })).toEqual([]);
    expect(intakeProblems({ ...base, round: { audience: 'requester', questions: [Q('Which page?'), Q('Which words?', 'Built for growth.'), Q('Bold?', 'Yes, bold.')] } })).toEqual([]);
    expect(intakeProblems({ ...base, round: { audience: 'requester', questions: [] } })).toEqual(['intake.round.questions lists 1 to 3 questions']);
    expect(intakeProblems({ ...base, round: { audience: 'requester', questions: [Q('a'), Q('b'), Q('c'), Q('d')] } })).toEqual(['intake.round.questions lists 1 to 3 questions']);
    expect(intakeProblems({ ...base, round: { audience: 'requester', questions: [{ text: 'Which page?' }] } })).toEqual(['intake.round.questions 1: recommended must be 1 to 300 characters']);
    expect(intakeProblems({ ...base, round: { audience: 'designer', questions: [Q('Which page?')] } })).toEqual(['intake.round.audience must be requester or project-manager']);
    expect(intakeProblems(base)).toEqual(['a request carries exactly one of intake.round and intake.requestSummary']);
    expect(intakeProblems({ ...base, requestSummary: ITEMS, round: { audience: 'requester', questions: [Q('Which page?')] } })).toEqual(['a request carries exactly one of intake.round and intake.requestSummary']);
    // The one-question shape before #961 is gone.
    expect(intakeProblems({ ...base, question: { audience: 'requester', text: 'Which page?' } })).toContain('intake: unknown fields question');
  });

  test('the answers settled so far ride along, one plain line each', () => {
    expect(intakeProblems({ ...base, requestSummary: ITEMS, settled: ['The heading is on the home page (Jagpal).'] })).toEqual([]);
    expect(intakeProblems({ ...base, requestSummary: ITEMS, settled: [''] })).toEqual(['intake.settled 1 must be 1 to 300 characters']);
    expect(intakeProblems({ ...base, requestSummary: ITEMS, settled: Array.from({ length: 21 }, () => 'x') })).toEqual(['intake.settled lists at most 20 answers']);
    expect(intakeProblems({ request: false, channels: [], settled: ['x'] })).toEqual(['not a request: no intake.settled']);
  });

  test('a judged addition may ask a round too', () => {
    const judged = { ...base, addition: 'addition', round: { audience: 'requester', questions: [Q('Which green, light or dark?', 'Dark green.')] } };
    expect(intakeProblems(judged, { judging: true })).toEqual([]);
    expect(intakeProblems({ ...judged, addition: 'none' }, { judging: true })).toEqual(['none: no intake.round or intake.requestSummary']);
  });

  test('the whole answer validates, and the schema the model gets carries the round', () => {
    const answer = JSON.stringify({ action: 'intake', summary: 'Asks to change the hero heading.', tickets: [], intake: { ...base, round: { audience: 'requester', questions: [Q('Which page?')] }, settled: [] } });
    expect(parseOutput(answer, 'intake', [])).toMatchObject({ ok: true });
    const schema = JSON.parse(readFileSync('.github/agents/coordinator-output.schema.json', 'utf8'));
    const intake = schema.properties.intake.properties;
    expect(intake.question).toBeUndefined();
    expect(intake.round.properties.audience.enum).toEqual(['requester', 'project-manager']);
    expect(intake.round.properties.questions.maxItems).toBe(3);
    expect(intake.round.properties.questions.items.required).toEqual(['text', 'recommended']);
    expect(intake.settled.maxItems).toBe(20);
  });

  test('the Slack message numbers the questions, gives each recommendation, and says "yes" accepts them', () => {
    const text = roundMessage([Q('Which page is the heading on?', 'The home page.'), Q('Should it be bold?', 'Yes, bold.')]);
    expect(text).toContain('*1.* Which page is the heading on?\nMy recommendation: The home page.');
    expect(text).toContain('*2.* Should it be bold?\nMy recommendation: Yes, bold.');
    expect(text).toContain('Reply "yes" to take my recommendations');
    expect(roundMessage([Q('Tell <!here> @channel?', 'x')])).not.toMatch(/<!here>|@channel/);
  });

  test('the record on the issue lists the round, numbered, with its recommendations', () => {
    const c = roundComment([Q('Which page?', 'The home page.')], 2);
    expect(c).toContain('Round 2 of at most 4');
    expect(c).toContain('1. Which page?');
    expect(c).toContain('Recommended: The home page.');
  });
});

test.describe('whose answer, and the cap (decision 29, Q35, Q37)', () => {
  test("the Requester's round goes to them; the Project Manager's goes to them on GitHub", () => {
    expect(roundPlan({ audience: 'requester', questions: [Q('Which page is the heading on?')] }, 0)).toEqual({ audience: 'requester', why: null, capped: false });
    expect(roundPlan({ audience: 'project-manager', questions: [Q('May the brand colour change?')] }, 0)).toEqual({ audience: 'project-manager', why: null, capped: false });
  });

  test('a Requester round with any question not in plain words goes to the Project Manager', () => {
    const p = roundPlan({ audience: 'requester', questions: [Q('Which page?'), Q('Edit src/pages/index.astro?')] }, 0);
    expect(p.audience).toBe('project-manager');
    expect(p.why).toContain('question 2');
    expect(roundPlan({ audience: 'requester', questions: [Q('Which page?', 'The one in PR 12.')] }, 0).audience).toBe('project-manager');
  });

  test('after 4 rounds a request still not clear goes to the Project Manager', () => {
    expect(ROUNDS_CAP).toBe(4);
    expect(roundPlan({ audience: 'requester', questions: [Q('Which page?')] }, 3)).toMatchObject({ audience: 'requester', capped: false });
    expect(roundPlan({ audience: 'requester', questions: [Q('Which page?')] }, 4)).toEqual({ audience: 'project-manager', why: 'it is still not clear after 4 rounds of questions (Q37 on #961)', capped: true });
    expect(REPLY.capped).toBe("This still isn't clear after 4 rounds of questions, so I've asked the Project Manager. You will hear here once they have answered.");
  });
});

test.describe('the state keeps the rounds and the answers (decision 29, Q20)', () => {
  test('round-trips through the issue body, and the Request Summary section lists the answers', () => {
    const s = state({ rounds: 2, settled: ['The heading is on the home page (Jagpal).'] });
    expect(parseState(withState('Body', s))).toEqual(s);
    expect(stateSection(s)).toContain('Settled in the conversation:\n\n- The heading is on the home page (Jagpal).');
    expect(stateSection(state({ stage: 'question', n: 0, items: [], rounds: 1 }))).toContain('round 1 of at most 4');
    expect(parseState(withState('Body', state({ rounds: -1 })))).toBeNull();
    expect(parseState(withState('Body', state({ settled: ['x'] })).replace('"settled":["x"]', '"settled":[3]'))).toBeNull();
  });

  test("each Role ticket's head carries the answers, for its Settled decisions", () => {
    const record = { channel: id('web-content'), thread: '1765100000.000100', user: REQUESTER, name: 'Jagpal', files: [], first: { channel: id('web-content'), thread: '1765100000.000100' }, words: 'Change the heading' };
    const head = slackChildHead({ request: 42, record, state: state({ stage: 'confirmed', settled: ['Bold, as recommended (Jagpal).'] }), channelName: () => 'web-content', attachments: null });
    expect(head).toContain('### Settled in the conversation');
    expect(head).toContain('- Bold, as recommended (Jagpal).');
    expect(slackChildHead({ request: 42, record, state: state({ stage: 'confirmed' }), channelName: () => 'web-content', attachments: null })).not.toContain('Settled in the conversation');
  });
});

test.describe("That's everything, start / Add something / Cancel request (decision 28, Q36)", () => {
  test('the summary asks "Is that everything before I start?" above the one button set', () => {
    expect(EVERYTHING_ASK).toBe('Is that everything before I start?');
    expect(BUTTON_TEXT).toEqual({ confirm: "That's everything, start", change: 'Add something', cancel: 'Cancel request' });
    const m = summaryMessage(42, 2, ITEMS);
    expect(m.text.split('\n').at(-1)).toBe(EVERYTHING_ASK);
    const ask = m.blocks.at(-2) as { text: { text: string } };
    expect(ask.text.text).toBe(EVERYTHING_ASK);
    const actions = m.blocks.at(-1) as { elements: { action_id: string; text: { text: string }; value: string }[] };
    expect(actions.elements.map((e) => [e.action_id, e.text.text, e.value])).toEqual([
      [ACTION.confirm, "That's everything, start", '42:2'],
      [ACTION.change, 'Add something', '42:2'],
      [ACTION.cancel, 'Cancel request', '42:2'],
    ]);
  });

  test('the reminder keeps the same one set', () => {
    const m = reminderMessage(42, 2, ITEMS);
    expect(REMINDER_HEAD).toContain("press That's everything, start");
    expect(REMINDER_HEAD).not.toContain('Change something');
    const actions = m.blocks.at(-1) as { elements: { text: { text: string } }[] };
    expect(actions.elements.map((e) => e.text.text)).toEqual(["That's everything, start", 'Add something', 'Cancel request']);
  });

  test('the replies and the stand-in line name the new buttons', () => {
    expect(REPLY.changeAsk).toBe("What would you like to add or change? Reply in this thread and I'll post a revised summary.");
    expect(REPLY.useButtons).toContain("That's everything, start");
    expect(REPLY.useButtons).not.toContain('Change something');
    expect(additionText('Sam', 'Alex')).toBe("Sam added to this request, so here's a revised summary. Alex, please press That's everything, start, or Add something.");
    expect(standInText('change', 'Sam', 'Alex')).toBe('Add something pressed by Sam, standing in for Alex.');
  });

  test('the old button ids still work, so a summary posted before #961 can still be answered', () => {
    expect(step({ action: { id: 'request_confirm', value: actionValue(42, 1) } })).toEqual({ do: 'confirm', n: 1 });
    expect(step({ action: { id: 'request_change', value: actionValue(42, 1) } })).toEqual({ do: 'change', n: 1 });
  });
});

test.describe('typed replies are read and the summary revised (decision 27, folds in #946)', () => {
  test("the Requester's typed reply to a waiting summary is judged, as others' are", () => {
    for (const text of ['and make it green', 'ok', 'yes']) expect(step({ text }), text).toEqual({ do: 'copy', restart: true, judge: true });
  });

  test('typed "cancel" still cancels, and a click still does what it did', () => {
    expect(step({ text: 'cancel' })).toEqual({ do: 'cancel' });
    expect(step({ action: { id: ACTION.cancel, value: actionValue(42, 1) } })).toEqual({ do: 'cancel' });
  });

  test("an answer to the Requester's round restarts the intake", () => {
    expect(step({ state: state({ stage: 'question', n: 0, items: [], rounds: 1 }), labels: ['slack-request', 'needs-info'], text: 'yes' })).toEqual({ do: 'copy', restart: true });
  });
});

// coordinator-apply.ts runs here as the workflow runs it, against a fake fetch (GitHub and Slack).
test.describe('the apply step posts the round, and the 5th goes to the Project Manager (Q37)', () => {
  const FAKE_FETCH = `data:text/javascript,${encodeURIComponent(`
const routes = JSON.parse(process.env.MOCK_ROUTES || '{}');
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  const method = init.method || 'GET';
  const key = method + ' ' + u.pathname.replace(/^\\/repos\\/o\\/r/, '');
  console.log('CALL ' + JSON.stringify({ key, body: init.body ? JSON.parse(init.body) : null }));
  const body = key in routes ? routes[key] : key.startsWith('POST /api/') ? { ok: true, ts: '1.2' } : method === 'GET' ? [] : {};
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
};
`)}`;
  type Call = { key: string; body: { labels?: string[]; body?: string; text?: string } | null };
  const record = { channel: id('web-content'), thread: '1765100000.000100', user: REQUESTER, name: 'Jagpal', files: [], first: { channel: id('web-content'), thread: '1765100000.000100' }, words: 'Change the heading' };

  function apply(s: IntakeState, intake: object): Call[] {
    const dir = mkdtempSync(join(tmpdir(), 'site-agents-961-'));
    try {
      const file = join(dir, 'answer.json');
      writeFileSync(file, JSON.stringify({ action: 'intake', summary: 'Asks to change the hero heading.', tickets: [], intake }));
      const body = withState(requestBody(record, CHANNELS), s);
      const routes = { 'GET /issues/400': { number: 400, id: 1, user: { login: 'chesamel-records[bot]' }, labels: [{ name: 'slack-request' }], state: 'open', body } };
      const r = spawnSync(process.execPath, ['--import', FAKE_FETCH, '.github/agents/coordinator-apply.ts'], {
        env: { PATH: process.env.PATH ?? '', GITHUB_REPOSITORY: 'o/r', GITHUB_TOKEN: 't', SLACK_BOT_TOKEN: 'x', RUN_URL: 'https://run', MOCK_ROUTES: JSON.stringify(routes), TICKET: '400', MODE: 'intake', RESULT: 'success', OUTPUT_FILE: file },
        encoding: 'utf8',
      });
      expect(r.status, r.stderr).toBe(0);
      return r.stdout.split('\n').filter((l) => l.startsWith('CALL ')).map((l) => JSON.parse(l.slice(5)) as Call);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  const round = { audience: 'requester', questions: [Q('Which page is the heading on?', 'The home page.'), Q('Should it be bold?', 'Yes, bold.')] };
  const stateOf = (calls: Call[]) => parseState(calls.filter((c) => c.key === 'PATCH /issues/400').at(-1)!.body!.body!);
  const slack = (calls: Call[]) => calls.filter((c) => c.key === 'POST /api/chat.postMessage').map((c) => c.body!.text!);
  const comments = (calls: Call[]) => calls.filter((c) => c.key === 'POST /issues/400/comments').map((c) => c.body!.body!).join('\n');

  test('a Requester round goes in the thread, numbered, and the state counts it and keeps the answers', () => {
    const calls = apply(state({ stage: 'question', n: 0, items: [], rounds: 1 }), { request: true, channels: ['web-content'], why: WHY, round, settled: ['Content only (Jagpal).'] });
    expect(slack(calls)).toEqual([roundMessage(round.questions)]);
    expect(stateOf(calls)).toMatchObject({ stage: 'question', rounds: 2, settled: ['Content only (Jagpal).'] });
    expect(calls.some((c) => c.key === 'POST /issues/400/labels' && c.body?.labels?.includes('needs-info'))).toBe(true);
    expect(comments(calls)).toContain('Round 2 of at most 4');
  });

  test('after 4 rounds the next goes to the Project Manager on GitHub, and the thread is told', () => {
    const calls = apply(state({ stage: 'question', n: 0, items: [], rounds: 4 }), { request: true, channels: ['web-content'], why: WHY, round });
    expect(slack(calls)).toEqual([REPLY.capped]);
    expect(stateOf(calls)).toMatchObject({ stage: 'pm-question', rounds: 5 });
    expect(comments(calls)).toContain('@JagpalSinghKooner, this Slack request is still not clear after 4 rounds of questions');
    expect(comments(calls)).toContain('1. Which page is the heading on?');
    // A 6th round already waits for the Project Manager: the thread isn't told about the cap again.
    const later = apply(state({ stage: 'question', n: 0, items: [], rounds: 5 }), { request: true, channels: ['web-content'], why: WHY, round });
    expect(slack(later)).toEqual([REPLY.pmQuestion]);
    expect(comments(later)).toContain('still not clear after 4 rounds of questions');
  });

  test('the Request Summary keeps the answers and asks "Is that everything before I start?"', () => {
    const calls = apply(state({ stage: 'question', n: 0, items: [], rounds: 2, settled: ['Home page (Jagpal).'] }), { request: true, channels: ['web-content'], why: WHY, requestSummary: ITEMS });
    expect(slack(calls).at(-1)!.endsWith(EVERYTHING_ASK)).toBe(true);
    expect(stateOf(calls)).toMatchObject({ stage: 'summary', n: 1, rounds: 2, settled: ['Home page (Jagpal).'] });
  });

  test('the Requester\'s own "ok" on a waiting summary changes nothing, and the thread is told how to start', () => {
    const calls = apply(state({ judge: REQUESTER }), { request: true, channels: ['web-content'], addition: 'none' });
    expect(slack(calls)).toEqual([REPLY.useButtons]);
    expect(stateOf(calls)?.judge).toBeUndefined();
  });
});
