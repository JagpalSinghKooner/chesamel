// #966 (ADR-0016 decision 37, Q31 and Q40 on #18's follow-ups): "Where's my
// request?" (or the like) in a request's thread gets a plain status at once,
// from plain word matching in the `slack` job, with no model run. First names
// only (decision 2). Pure rules in .github/agents/slack-status.ts.

import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { isStatusQuestion, partState, statusText, type StatusPart } from '../.github/agents/slack-status.ts';
import type { IntakeState, SummaryItem } from '../.github/agents/slack-summary.ts';

const ITEMS: SummaryItem[] = [{ page: 'Home page', change: 'The hero heading reads "Built for growth".', same: 'Everything below the hero.' }];
const state = (over: Partial<IntakeState> = {}): IntakeState => ({ stage: 'confirmed', n: 1, items: ITEMS, by: 'Alex', ...over });
const base = { requester: 'Alex', pm: 'Jagpal', open: true, labels: [] as string[], state: state(), parts: [] as StatusPart[] };

test.describe('#966: what counts as a status question', () => {
  for (const text of [
    "Where's my request?",
    'where is my request',
    'Where’s my request??',
    'Hi, where are we with this?',
    "What's the status?",
    'status?',
    'Status update please',
    'Any update?',
    'any updates on this?',
    'Any news yet?',
    "How's it going?",
    'how is my request going',
    'Is it done yet?',
    'Is this live?',
    'Hey, any progress? Thanks',
    'Any update on this request?',
    "What's happening with my request?",
    'When will it be live?',
    'ETA?',
    'Is my change done yet?',
  ]) {
    test(`"${text}" asks for the status`, () => expect(isStatusQuestion(text)).toBe(true));
  }
  for (const text of [
    'cancel',
    'ok',
    'The status page needs a new heading',
    'Can you also change the footer? Where is the logo?',
    'Make the heading green',
    'Where is the contact form on the home page?',
    'update the heading to say hello',
    '',
  ]) {
    test(`"${text}" is not a status question`, () => expect(isStatusQuestion(text)).toBe(false));
  }
});

test.describe('#966: each part of the request', () => {
  const part = (over: Partial<Parameters<typeof partState>[0]> = {}) => partState({ open: true, stateReason: null, labels: [], goAhead: false, pull: null, ...over });
  test('closed as completed is done; closed as not planned is dropped; parked never counts', () => {
    expect(part({ open: false, stateReason: 'completed' })).toBe('done');
    expect(part({ open: false, stateReason: 'not_planned' })).toBe('dropped');
    expect(part({ labels: ['parked'] })).toBe('dropped');
  });
  test('stopped, the go-ahead, a question', () => {
    expect(part({ labels: ['needs-human', 'in-progress'] })).toBe('stopped');
    expect(part({ labels: ['needs-info'], goAhead: true })).toBe('go-ahead');
    expect(part({ labels: ['needs-info'] })).toBe('question');
  });
  test('its pull request: checking, then the Approves', () => {
    const pull = { previewPosted: false, approved: false, needsPm: false, pmApproved: false };
    expect(part({ labels: ['in-progress'], pull })).toBe('checking');
    expect(part({ pull: { ...pull, previewPosted: true } })).toBe('approve');
    expect(part({ pull: { ...pull, previewPosted: true, approved: true, needsPm: true } })).toBe('pm-approve');
    expect(part({ pull: { ...pull, previewPosted: true, approved: true, needsPm: true, pmApproved: true } })).toBe('approved');
    expect(part({ pull: { ...pull, previewPosted: true, approved: true } })).toBe('approved');
  });
  test('being built, or waiting to start', () => {
    expect(part({ labels: ['in-progress', 'ready-for-agent'] })).toBe('building');
    expect(part({ labels: ['ready-for-agent'] })).toBe('waiting');
  });
});

test.describe('#966: the plain status', () => {
  test("the ticket's own example: 2 of 3 tasks done, the design part waits for the go-ahead", () => {
    const parts: StatusPart[] = [
      { state: 'done', change: 'content' },
      { state: 'done', change: 'repair' },
      { state: 'go-ahead', change: 'design' },
    ];
    expect(statusText({ ...base, parts })).toBe("2 of 3 tasks done, the design part waits for Jagpal's go-ahead.");
  });
  test('several parts still open are each named, the same ones counted together', () => {
    const parts: StatusPart[] = [
      { state: 'done', change: 'content' },
      { state: 'building', change: 'content' },
      { state: 'building', change: 'content' },
      { state: 'approve', change: 'layout' },
      { state: 'dropped', change: 'design' },
    ];
    expect(statusText({ ...base, parts })).toBe("1 of 4 tasks done, 2 content parts are being built and the layout part waits for Alex's Approve on its Preview.");
  });
  test('every wording', () => {
    const one = (s: StatusPart['state'], change: StatusPart['change'] = 'seo') => statusText({ ...base, parts: [{ state: s, change }] });
    expect(one('stopped')).toBe('0 of 1 task done, the SEO part has stopped and is with Jagpal to sort out.');
    expect(one('question')).toBe('0 of 1 task done, the SEO part has a question for Jagpal.');
    expect(one('pm-approve')).toBe("0 of 1 task done, the SEO part waits for Jagpal's Approve on its Preview.");
    expect(one('approved')).toBe('0 of 1 task done, the SEO part is approved and on its way to the website.');
    expect(one('checking')).toBe('0 of 1 task done, the SEO part is built and being checked.');
    expect(one('waiting')).toBe('0 of 1 task done, the SEO part waits to start.');
    expect(one('waiting', null)).toBe('0 of 1 task done, one part waits to start.');
  });
  test('all done', () => {
    expect(statusText({ ...base, parts: [{ state: 'done', change: 'content' }, { state: 'done', change: 'design' }] })).toBe('All 2 tasks done.');
    expect(statusText({ ...base, parts: [{ state: 'done', change: 'content' }] })).toBe('All done.');
  });
  test('before the split: still being read, a round of questions, the summary, Add something, planning', () => {
    expect(statusText({ ...base, state: null })).toBe("This request is still being read. You'll hear here soon.");
    expect(statusText({ ...base, state: state({ stage: 'question' }) })).toBe('It waits for Alex to answer the questions above.');
    expect(statusText({ ...base, state: state({ stage: 'pm-question' }) })).toBe('It waits for one answer from Jagpal.');
    expect(statusText({ ...base, state: state({ stage: 'summary' }) })).toBe("It waits for Alex to press That's everything, start on the summary above.");
    expect(statusText({ ...base, state: state({ stage: 'change' }) })).toBe('It waits for Alex to say here what to add or change.');
    expect(statusText({ ...base, parts: [{ state: 'dropped', change: 'content' }] })).toBe('Confirmed, and the work is being planned.');
  });
  test('a late change waiting for its summary still says so first', () => {
    const parts: StatusPart[] = [{ state: 'building', change: 'content' }];
    expect(statusText({ ...base, state: state({ stage: 'summary', late: true }), parts })).toBe(
      "It waits for Alex to press That's everything, start on the summary above. 0 of 1 task done, the content part is being built.",
    );
  });
  test('a Needs changes waiting for its answer', () => {
    const parts: StatusPart[] = [{ state: 'checking', change: 'content' }];
    expect(statusText({ ...base, state: state({ changes: { pr: 9, sha: 'a'.repeat(40) } }), parts })).toBe(
      '0 of 1 task done, the content part is built and being checked. It waits for Alex to say here what should be different.',
    );
  });
  test('closed, cancelled, expired, or with the Project Manager', () => {
    expect(statusText({ ...base, open: false, state: state({ stage: 'cancelled' }) })).toBe('This request was cancelled.');
    expect(statusText({ ...base, open: false, state: state({ stage: 'expired' }) })).toBe(
      'This request closed because its summary had no answer for 5 days. Post it again as a new message to start over.',
    );
    expect(statusText({ ...base, open: false, stateReason: 'not_planned', state: null })).toBe('This request is closed, so nothing more will happen on it.');
    expect(statusText({ ...base, open: false, stateReason: 'completed', parts: [{ state: 'done', change: 'content' }] })).toBe('All done.');
    expect(statusText({ ...base, labels: ['needs-human'], parts: [{ state: 'building', change: 'content' }] })).toBe(
      'This request is with Jagpal to sort out. 0 of 1 task done, the content part is being built.',
    );
  });
  test('first names only, made safe for Slack', () => {
    expect(statusText({ ...base, requester: '<!channel>', state: state({ stage: 'summary' }) })).toBe("It waits for &lt;!channel&gt; to press That's everything, start on the summary above.");
  });
});

test.describe('#966: the slack job answers before anything else, with no model', () => {
  const src = readFileSync('.github/agents/slack-receive.ts', 'utf8');
  test('a status question is checked before threadStep and before "no open request"', () => {
    const asked = src.indexOf('isStatusQuestion(');
    expect(asked).toBeGreaterThan(-1);
    expect(asked).toBeLessThan(src.indexOf("if (!issue) return 'recorded only"));
    expect(asked).toBeLessThan(src.indexOf('threadStep({'));
  });
  test('it never starts a run, and only notes its asker as having posted (decision 26)', () => {
    const fn = src.slice(src.indexOf('async function statusAnswer('), src.indexOf('\n}\n', src.indexOf('async function statusAnswer(')));
    expect(fn).toContain('statusText(');
    expect(fn).not.toContain('dispatch(');
    expect(fn).not.toContain('comment(');
    expect(fn.match(/'PATCH'/g)?.length).toBe(1);
    expect(fn).toContain('posted: [...(state!.posted ?? []), p.slack.user]');
  });
});
