// Fixture events and tickets for the Site Agent engine (#17).
// tests/site-agents-engine.spec.ts runs them in `Build and test`.

import type { GitHubEvent, Payload, Ticket } from './engine.ts';

const PM = 'JagpalSinghKooner';
const BOT = 'chesamel-bot[bot]';
const STRANGER = 'someone-else';

export interface EventFixture {
  name: string;
  eventName: string;
  event: GitHubEvent;
  actor?: string;
  expect: Payload | null;
}

const labelled = (label: string, sender: string, action = 'labeled', labels: string[] = []): GitHubEvent => ({
  action,
  sender: { login: sender },
  label: { name: label },
  issue: { number: 200, labels: labels.map((name) => ({ name })) },
});

const comment = (sender: string, labels: string[], onPr = false): GitHubEvent => ({
  action: 'created',
  sender: { login: sender },
  issue: { number: 201, labels: labels.map((name) => ({ name })), ...(onPr ? { pull_request: {} } : {}) },
  comment: { user: { login: sender }, html_url: 'https://github.com/o/r/issues/201#issuecomment-1' },
});

const merged = (sender: string, merged = true, body = 'Ticket: #202\n\nWhat changed.'): GitHubEvent => ({
  action: 'closed',
  sender: { login: sender },
  pull_request: { number: 300, merged, body, head: { ref: '202-some-slug' } },
});

export const EVENTS: EventFixture[] = [
  {
    name: 'the Project Manager labels a ticket ready-for-agent',
    eventName: 'issues',
    event: labelled('ready-for-agent', PM),
    expect: { kind: 'ready', ticket: 200, actor: PM, message: '#200 labelled ready-for-agent' },
  },
  {
    name: 'chesamel-bot labels a ticket ready-for-agent',
    eventName: 'issues',
    event: labelled('ready-for-agent', BOT),
    expect: { kind: 'ready', ticket: 200, actor: BOT, message: '#200 labelled ready-for-agent' },
  },
  { name: 'a stranger labels a ticket ready-for-agent', eventName: 'issues', event: labelled('ready-for-agent', STRANGER), expect: null },
  { name: 'another label does nothing', eventName: 'issues', event: labelled('bug', PM), expect: null },
  {
    name: 'the Project Manager removes needs-human',
    eventName: 'issues',
    event: labelled('needs-human', PM, 'unlabeled'),
    expect: { kind: 'restart', ticket: 200, actor: PM, message: 'needs-human removed from #200' },
  },
  { name: 'chesamel-bot removing needs-human restarts nothing', eventName: 'issues', event: labelled('needs-human', BOT, 'unlabeled'), expect: null },
  {
    name: "the Project Manager's comment on a needs-info ticket restarts it",
    eventName: 'issue_comment',
    event: comment(PM, ['ready-for-agent', 'needs-info']),
    expect: { kind: 'restart', ticket: 201, actor: PM, message: 'https://github.com/o/r/issues/201#issuecomment-1' },
  },
  {
    name: "the Project Manager's comment on a needs-human ticket restarts it",
    eventName: 'issue_comment',
    event: comment(PM, ['ready-for-agent', 'needs-human']),
    expect: { kind: 'restart', ticket: 201, actor: PM, message: 'https://github.com/o/r/issues/201#issuecomment-1' },
  },
  { name: "chesamel-bot's comment on a needs-info ticket restarts nothing", eventName: 'issue_comment', event: comment(BOT, ['needs-info']), expect: null },
  { name: "a stranger's comment on a needs-info ticket restarts nothing", eventName: 'issue_comment', event: comment(STRANGER, ['needs-info']), expect: null },
  { name: "the Project Manager's comment on a ticket that isn't waiting does nothing", eventName: 'issue_comment', event: comment(PM, ['ready-for-agent']), expect: null },
  { name: "the Project Manager's comment on a pull request does nothing", eventName: 'issue_comment', event: comment(PM, ['needs-info'], true), expect: null },
  {
    name: 'the Project Manager merges a pull request',
    eventName: 'pull_request_target',
    event: merged(PM),
    expect: { kind: 'merged', ticket: 202, actor: PM, message: '300' },
  },
  {
    name: 'a merged pull request without a Ticket line falls back to its branch',
    eventName: 'pull_request_target',
    event: merged(BOT, true, 'No ticket line.'),
    expect: { kind: 'merged', ticket: 202, actor: BOT, message: '300' },
  },
  { name: 'a pull request closed without merging does nothing', eventName: 'pull_request_target', event: merged(PM, false), expect: null },
  { name: 'a merge by a stranger does nothing', eventName: 'pull_request_target', event: merged(STRANGER), expect: null },
  {
    name: 'a manual run with a ticket',
    eventName: 'workflow_dispatch',
    event: { sender: { login: PM }, inputs: { ticket: '204' } },
    expect: { kind: 'manual', ticket: 204, actor: PM, message: 'run by hand' },
  },
  {
    name: 'a manual run without a ticket',
    eventName: 'workflow_dispatch',
    event: { sender: { login: PM }, inputs: { ticket: '' } },
    expect: { kind: 'manual', ticket: null, actor: PM, message: 'run by hand' },
  },
  { name: 'a manual run by a stranger does nothing', eventName: 'workflow_dispatch', event: { sender: { login: STRANGER }, inputs: {} }, expect: null },
  { name: 'any other event does nothing', eventName: 'push', event: { sender: { login: PM } }, expect: null },
];

export const ticket = (number: number, over: Partial<Ticket> = {}): Ticket => ({
  number,
  open: true,
  author: PM,
  labels: ['ready-for-agent', 'role:developer'],
  openBlockers: [],
  ...over,
});
