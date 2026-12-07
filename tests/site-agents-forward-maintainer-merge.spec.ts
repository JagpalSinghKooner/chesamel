import { test, expect } from '@playwright/test';
import { BOT, MAINTAINER, TRUSTED, payloadProblem, toPayload } from '../.github/agents/engine';

// #807: a Harness Developer pull request merges by chesamel-maintainer's
// auto-merge (#653), so GitHub names chesamel-maintainer[bot] as the merge's
// sender. That merge is forwarded as chesamel-bot's; nothing else from the
// App is.

const sender = { login: MAINTAINER };
const pr = (merged: boolean) => ({ number: 804, merged, body: 'Ticket: #790\n', head: { ref: '790-one-policy-run' } });

test('a merge by chesamel-maintainer is forwarded as kind merged, actor chesamel-bot', () => {
  for (const eventName of ['pull_request_target', 'pull_request']) {
    const p = toPayload(eventName, { action: 'closed', sender, pull_request: pr(true) });
    expect(p).toEqual({ kind: 'merged', ticket: 790, actor: BOT, message: '804' });
    expect(payloadProblem(p)).toBeNull();
  }
});

test('the ticket falls back to the branch when the body names none', () => {
  const p = toPayload('pull_request_target', { action: 'closed', sender, pull_request: { ...pr(true), body: null } });
  expect(p).toMatchObject({ kind: 'merged', ticket: 790, actor: BOT });
});

test('chesamel-maintainer closing a pull request unmerged forwards nothing', () => {
  expect(toPayload('pull_request_target', { action: 'closed', sender, pull_request: pr(false) })).toBeNull();
});

test('chesamel-maintainer opening or labelling a pull request forwards nothing', () => {
  expect(toPayload('pull_request_target', { action: 'opened', sender, pull_request: pr(false) })).toBeNull();
  expect(toPayload('pull_request_target', { action: 'labeled', sender, label: { name: 'ready-for-agent' }, pull_request: pr(false) })).toBeNull();
});

test('chesamel-maintainer labels on an issue start nothing', () => {
  const issue = { number: 807, labels: [{ name: 'paused' }], user: { login: 'JagpalSinghKooner' } };
  for (const name of ['ready-for-agent', 'change-request']) {
    expect(toPayload('issues', { action: 'labeled', sender, label: { name }, issue })).toBeNull();
  }
  expect(toPayload('issues', { action: 'unlabeled', sender, label: { name: 'needs-human' }, issue })).toBeNull();
  expect(toPayload('issues', { action: 'unlabeled', sender, label: { name: 'paused' }, issue })).toBeNull();
  expect(toPayload('issues', { action: 'closed', sender, issue })).toBeNull();
});

test('a chesamel-maintainer comment restarts nothing', () => {
  const issue = { number: 807, labels: [{ name: 'needs-info' }] };
  expect(toPayload('issue_comment', { action: 'created', sender, issue, comment: { user: sender, html_url: 'x' } })).toBeNull();
});

test('a chesamel-maintainer manual run starts nothing', () => {
  expect(toPayload('workflow_dispatch', { sender, inputs: { ticket: '807' } })).toBeNull();
  expect(toPayload('workflow_dispatch', {}, MAINTAINER)).toBeNull();
});

test('chesamel-maintainer stays out of TRUSTED, and the dispatcher refuses it as an actor', () => {
  expect(TRUSTED as readonly string[]).not.toContain(MAINTAINER);
  expect(payloadProblem({ kind: 'merged', ticket: 790, actor: MAINTAINER, message: '804' })).not.toBeNull();
});

test('someone else merging still forwards nothing', () => {
  expect(toPayload('pull_request_target', { action: 'closed', sender: { login: 'someone' }, pull_request: pr(true) })).toBeNull();
});
