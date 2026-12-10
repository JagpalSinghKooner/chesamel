// #936 (decision 14 on #18, Q5 on #936, ADR-0016 decision 29): a Slack
// request's Role ticket asks its Requester in the request's thread, not the
// Project Manager, and the Requester's reply there answers it and restarts
// that ticket. Rules in .github/agents/audience.ts, slack-split.ts
// (progressStep) and slack-summary.ts (threadStep).

import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { QUESTION_END, TOP_LINE, decideAudience, hasRequester, requesterQuestion } from '../.github/agents/audience.ts';
import { GO_AHEAD_MARK, progressStep, requesterQuestionText } from '../.github/agents/slack-split.ts';
import { parseChannels, requestBody, type RequestRecord } from '../.github/agents/slack-intake.ts';
import { threadStep, withState, type IntakeState, type SummaryItem } from '../.github/agents/slack-summary.ts';
import { BOT, SLACK_REQUEST } from '../.github/agents/engine.ts';

const CHANNELS = parseChannels(readFileSync('.github/policy/channels.json', 'utf8'));
const id = (name: string) => CHANNELS.find((c) => c.name === name)!.id;
const ITEMS: SummaryItem[] = [{ page: 'Home page', change: 'The hero heading reads "Built for growth".', same: 'The picture and the button.' }];
const REQUESTER = 'U0REQUEST01';
const COLLEAGUE = 'U0COLLEAG01';
const PEOPLE = [
  { slack: REQUESTER, name: 'Alex', kind: 'Requester' },
  { slack: COLLEAGUE, name: 'Sam', kind: 'Content Editor' },
];
const record: RequestRecord = {
  channel: id('web-content'),
  thread: '1765100000.000100',
  user: REQUESTER,
  name: 'Alex',
  files: [],
  first: { channel: id('web-content'), thread: '1765100000.000100' },
  words: 'Please change the hero heading',
};
const confirmed: IntakeState = { stage: 'confirmed', n: 1, items: ITEMS, by: 'Alex' };
const ASK = 'Should the heading say "Built for growth" or "Made for growth"?';

test.describe('a Slack request has a Requester to ask (#936)', () => {
  test('a Role ticket under a slack-request may ask its Requester; the request itself still asks by its intake', () => {
    expect(hasRequester([SLACK_REQUEST])).toBe(true);
    expect(hasRequester([SLACK_REQUEST, 'needs-info'], ['role:developer'])).toBe(true);
    expect(hasRequester(null, [SLACK_REQUEST])).toBe(false);
    expect(decideAudience('requester', ASK, hasRequester([SLACK_REQUEST]))).toEqual({ audience: 'requester', why: null });
  });

  test("the question a stop comment puts to the Requester, before or after the Report job's rewrite", () => {
    expect(requesterQuestion(`Audience: Requester\n\n${ASK}`)).toBe(ASK);
    expect(requesterQuestion(`${TOP_LINE.requester}\n\n${ASK}`)).toBe(ASK);
    // the Designer's note to the Project Manager after it isn't asked in the thread
    expect(requesterQuestion(`${TOP_LINE.requester}\n\n${ASK}\n\n${QUESTION_END}\n@someone, a note? With two? Question marks?`)).toBe(ASK);
  });

  test("a question for the Project Manager, or one that fails the plain-words check, isn't the Requester's", () => {
    expect(requesterQuestion(`Audience: Project Manager\n\n${ASK}`)).toBeNull();
    expect(requesterQuestion(`${TOP_LINE['project-manager']}\n\n${ASK}`)).toBeNull();
    expect(requesterQuestion(ASK)).toBeNull(); // no audience: the Project Manager
    expect(requesterQuestion('Audience: Requester\n\nShould src/pages/index.astro change?')).toBeNull();
    expect(requesterQuestion(`${GO_AHEAD_MARK}\n${TOP_LINE['project-manager']}\n\nGo ahead?`)).toBeNull();
  });
});

test.describe("the question goes to the request's thread (#936)", () => {
  const request = { number: 42, labels: [SLACK_REQUEST], author: 'chesamel-records[bot]', body: withState(requestBody(record, CHANNELS), confirmed), open: true };
  const child = { number: 50, title: 'Hero words', labels: ['role:content-writer', 'ready-for-agent'], author: BOT, body: '## Parent', open: true };
  const step = (over: Partial<Parameters<typeof progressStep>[0]> = {}) => progressStep({ label: 'needs-info', issue: child, parent: request, botComments: [], ...over });

  test("a Requester question is asked in the thread, word for word, naming the part", () => {
    const s = step({ requesterQuestion: ASK });
    expect(s).toMatchObject({ do: 'post', request: 42, text: requesterQuestionText('Hero words', ASK) });
    expect(requesterQuestionText('Hero words', ASK)).toBe(`One part of this request ("Hero words") has a question for you: ${ASK} Reply here in this thread to answer it.`);
    expect(s.do === 'post' && s.record.thread).toBe('1765100000.000100');
  });

  test("Slack's escapes, and no ping", () => {
    expect(requesterQuestionText('A <b>', 'Use @here & <this>?')).toBe('One part of this request ("A &lt;b&gt;") has a question for you: Use @⁠here &amp; &lt;this&gt;? Reply here in this thread to answer it.');
  });

  test("a question for the Project Manager still says it waits for them; needs-human is unchanged", () => {
    expect(step({ requesterQuestion: null })).toMatchObject({ do: 'post', text: 'One part of this request ("Hero words") has a question for the Project Manager, so it waits for their answer.' });
    expect(step({ label: 'needs-human', requesterQuestion: ASK })).toMatchObject({ text: 'One part of this request ("Hero words") has stopped and has gone to the Project Manager to sort out.' });
  });

  test('slack-progress.ts reads the stop comment, waiting a little for it, only for a Slack Role ticket', () => {
    const src = readFileSync('.github/agents/slack-progress.ts', 'utf8');
    // only a comment made after the label counts: a Role labels first, then comments
    expect(src).toContain('pendingRequesterQuestion(n, 0)');
    expect(src).toContain("!own && label === 'needs-info' && parent && labels(parent).includes(SLACK_REQUEST)");
    expect(src).toContain('requesterQuestion: question');
  });
});

test.describe("the Requester's reply answers it and restarts that ticket (#936)", () => {
  const step = (over: Partial<Parameters<typeof threadStep>[0]> = {}) =>
    threadStep({ issue: 42, open: true, requester: REQUESTER, user: REQUESTER, state: confirmed, labels: [SLACK_REQUEST], text: 'Built for growth', people: PEOPLE, split: true, asking: [50], ...over });

  test("the Requester's typed reply answers every Role ticket waiting on them, before any late-change judging", () => {
    expect(step()).toEqual({ do: 'answer', tickets: [50] });
    expect(step({ asking: [50, 51] })).toEqual({ do: 'answer', tickets: [50, 51] });
  });

  test('with no question waiting, a reply is judged as before (#924)', () => {
    expect(step({ asking: [] })).toEqual({ do: 'copy', restart: true, judge: true });
    expect(step({ asking: undefined })).toEqual({ do: 'copy', restart: true, judge: true });
  });

  test("cancel still cancels; someone else's reply never answers the Requester's question", () => {
    expect(step({ text: 'cancel' })).toEqual({ do: 'cancel' });
    expect(step({ user: COLLEAGUE })).toMatchObject({ do: 'copy', judge: true });
  });

  test('slack-receive copies the reply onto each ticket and sends slack-restart; the dispatcher restarts a Slack Role ticket', () => {
    const recv = readFileSync('.github/agents/slack-receive.ts', 'utf8');
    const answer = recv.slice(recv.indexOf("case 'answer':"));
    expect(answer.indexOf('replyComment(record.name, p.message)')).toBeGreaterThan(0);
    expect(answer.indexOf("kind: 'slack-restart', ticket: t")).toBeGreaterThan(answer.indexOf('replyComment(record.name, p.message)'));
    // read as slack-progress.ts reads it, so the thread and the restart agree on whose question it is
    expect(recv).toContain('pendingRequesterQuestion(c.number, 0)');
    const dispatch = readFileSync('.github/agents/dispatch.ts', 'utf8');
    const fn = dispatch.slice(dispatch.indexOf('async function slackRestart('));
    expect(fn).toContain('slackRoleTicket(');
    expect(fn).toContain('restart(n, workflows)');
  });
});
