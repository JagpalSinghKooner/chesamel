import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import {
  developerTools,
  extractHandoff,
  parentDone,
  payloadProblem,
  plan,
  ticketOf,
  toPayload,
  whichCap,
  type Payload,
} from '../.github/agents/engine';
import { EVENTS, ticket } from '../.github/agents/fixtures';

// The Site Agent engine (#17): the forwarder, the dispatcher's frontier, the
// handoff copy and the Developer's limits, on fixtures, plus the workflow rules.

const DEV = new Set(['role-developer.yml']);
const yml = (name: string) => readFileSync(`.github/workflows/${name}`, 'utf8');

for (const f of EVENTS) {
  test(`forwarder: ${f.name}`, () => {
    expect(toPayload(f.eventName, f.event, f.actor)).toEqual(f.expect);
  });
}

test('forwarder: every payload it sends passes the dispatcher', () => {
  for (const f of EVENTS.filter((e) => e.expect)) expect(payloadProblem(f.expect)).toBeNull();
});

test('dispatcher: a relay payload starts a ticket exactly as a forwarded label does', () => {
  const forwarded = toPayload('issues', EVENTS[0].event)!;
  const relayed: Payload = { kind: 'ready', ticket: 200, actor: 'JagpalSinghKooner', message: 'from Slack' };
  expect(payloadProblem(relayed)).toBeNull();
  expect(payloadProblem(forwarded)).toBeNull();
  const tickets = [ticket(200)];
  expect(plan(tickets, DEV)).toEqual(plan(tickets, DEV));
  expect(plan(tickets, DEV).start).toEqual([{ ticket: 200, role: 'developer' }]);
});

test("dispatcher: a payload whose actor isn't the Project Manager or chesamel-bot starts nothing", () => {
  expect(payloadProblem({ kind: 'ready', ticket: 200, actor: 'someone-else', message: '' })).toMatch(/not the Project Manager/);
  expect(payloadProblem({ kind: 'ready', ticket: 200, actor: 'github-actions[bot]', message: '' })).toMatch(/not the Project Manager/);
  expect(payloadProblem({ kind: 'restart', ticket: 200, actor: 'chesamel-bot[bot]', message: '' })).toMatch(/only JagpalSinghKooner/);
  expect(payloadProblem({ kind: 'launch' as never, ticket: 200, actor: 'JagpalSinghKooner', message: '' })).toMatch(/unknown kind/);
  expect(payloadProblem(null)).toBe('no payload');
});

test('dispatcher: never more than 3 in flight, lowest number first', () => {
  const tickets = [ticket(9), ticket(4), ticket(7), ticket(5), ticket(2, { labels: ['ready-for-agent', 'role:developer', 'in-progress'] })];
  expect(plan(tickets, DEV).start.map((s) => s.ticket)).toEqual([4, 5]);
  const full = [1, 2, 3].map((n) => ticket(n, { labels: ['role:developer', 'in-progress'] }));
  expect(plan([...full, ticket(10)], DEV).start).toEqual([]);
});

test('dispatcher: starts only frontier tickets', () => {
  const tickets = [
    ticket(11, { openBlockers: [10] }),
    ticket(12, { labels: ['ready-for-agent', 'role:developer', 'needs-info'] }),
    ticket(13, { labels: ['ready-for-agent', 'role:developer', 'needs-human'] }),
    ticket(14, { labels: ['ready-for-agent'] }), // a split parent: no role
    ticket(15, { labels: ['ready-for-agent', 'role:developer', 'role:designer'] }),
    ticket(16, { labels: ['role:developer'] }),
    ticket(17, { author: 'someone-else' }),
    ticket(18, { open: false }),
    ticket(19),
  ];
  expect(plan(tickets, DEV).start).toEqual([{ ticket: 19, role: 'developer' }]);
});

test('dispatcher: a Role with no workflow yet is skipped without using a slot (Q10)', () => {
  const p = plan([ticket(3, { labels: ['ready-for-agent', 'role:designer'] }), ticket(8)], DEV);
  expect(p.skipped).toEqual([{ ticket: 3, reason: 'no role-designer.yml yet' }]);
  expect(p.start).toEqual([{ ticket: 8, role: 'developer' }]);
  expect(plan([ticket(3, { labels: ['ready-for-agent', 'role:designer'] })], new Set(['role-designer.yml'])).start).toEqual([
    { ticket: 3, role: 'designer' },
  ]);
});

test('dispatcher: a manual run naming a ticket starts it first', () => {
  expect(plan([ticket(4), ticket(5), ticket(6), ticket(30)], DEV, 30).start.map((s) => s.ticket)).toEqual([30, 4, 5]);
});

test('after merge: the Handoff section is copied, and the ticket comes from the body', () => {
  const body = 'Ticket: #42\n\nWhat changed.\n\n## Screenshots\n\nNo visible change.\n\n## Handoff\n\n**Landed:** this.\n**Gotchas:** none.\n';
  expect(extractHandoff(body)).toBe('**Landed:** this.\n**Gotchas:** none.');
  expect(extractHandoff('Ticket: #42\n\nNo handoff here.')).toBeNull();
  // #114: the agent repeated handoff.md's heading under `## Handoff`.
  expect(extractHandoff('Ticket: #111\n\n## Handoff\n\n## Handoff from #111: Test A\n\n**Landed:** this.\n')).toBe('**Landed:** this.');
  expect(extractHandoff('## Handoff\n\n**Landed:** a.\n\n## Handoff from #2: later\n\nb')).toBe('**Landed:** a.');
  expect(extractHandoff('## Handoff\n\n## Handoff from #1: t\n')).toBeNull();
  expect(ticketOf(body)).toBe(42);
  expect(ticketOf('Closes #42')).toBeNull();
  expect(ticketOf('', '42-a-slug')).toBe(42);
});

test('after merge: a parent closes only when every child is closed', () => {
  expect(parentDone([{ open: false }, { open: false }])).toBe(true);
  expect(parentDone([{ open: false }, { open: true }])).toBe(false);
  expect(parentDone([])).toBe(false);
});

test('report: the caps in Q5 are named', () => {
  expect(whichCap('turns', 'failure', 10)).toBe('turns');
  expect(whichCap('', 'cancelled', 120)).toBe('time');
  expect(whichCap('', 'failure', 119)).toBe('time');
  expect(whichCap('', 'failure', 30)).toBeNull();
  expect(whichCap('', 'success', 120)).toBeNull();
});

test("developer: its commands are the list, and no one else's text can reach it", () => {
  const { allowed, banned } = developerTools(55);
  // #1161: no gh command at all; its stop and comment are files the push job reads.
  expect(allowed.filter((a) => a.startsWith('Bash(gh '))).toEqual([]);
  expect(allowed.some((a) => /gh (api|search)|gh issue view|WebFetch|WebSearch/.test(a))).toBe(false);
  for (const b of ['WebFetch', 'WebSearch', 'Bash(gh api:*)', 'Bash(gh issue view:*)', 'Bash(gh search:*)', 'Bash(git push:*)', 'Bash(gh issue comment:*)', 'Bash(gh pr merge:*)']) {
    expect(banned).toContain(b);
  }
});

test('workflows: every one starts read-only, and none sets show_full_output', () => {
  for (const name of ['forwarder.yml', 'dispatcher.yml', 'role-developer.yml']) {
    expect(yml(name)).toMatch(/^permissions: \{\}$/m);
    expect(yml(name)).not.toMatch(/show_full_output/);
  }
});

// #863: the `slack` job holds the Slack bot token too, only for a payload
// chesamel-slack sent (tests/site-agents-slack-relay.spec.ts checks its `if:`).
// #923: slack-due holds chesamel-bot's token and the Slack bot token too, to
// remind and close Slack requests (tests/site-agents-slack-remind.spec.ts).
// #1295: health (the watchdog, no model) holds chesamel-bot's token for its
// poke and the Slack bot token for its one #web-pm post
// (tests/site-agents-watchdog.spec.ts checks its `if:`).
test('workflows: the forwarder and dispatcher run no pull request code, and only after-merge, canary-watch, slack-due, slack and health hold a secret', () => {
  const fwd = yml('forwarder.yml');
  expect(fwd).not.toMatch(/secrets\.|environment:/);
  expect(fwd).toMatch(/ref: main\n/);
  expect(fwd).not.toMatch(/head\.(sha|ref)|github\.head_ref|npm (ci|install)/);
  const disp = yml('dispatcher.yml');
  expect(disp).toMatch(/^on:\n {2}repository_dispatch:\n {4}types: \[site-agents\]\n\n/m);
  expect(disp).toMatch(/concurrency:\n\s+group: dispatcher\n\s+cancel-in-progress: false/);
  expect(disp.match(/environment: agents/g)).toHaveLength(5);
  const jobs = parse(disp).jobs as Record<string, { environment?: string }>;
  expect(Object.keys(jobs).filter((j) => jobs[j].environment === 'agents')).toEqual(['after-merge', 'canary-watch', 'slack-due', 'slack', 'health']);
  // #920: the slack job mints chesamel-bot's token too, for its comments, labels and dispatches (since #1247 chesamel-records opens the slack-request record).
  expect(disp.match(/secrets\.[A-Z_]+/g)).toEqual([
    'secrets.CHESAMEL_BOT_APP_ID',
    'secrets.CHESAMEL_BOT_PRIVATE_KEY',
    'secrets.CHESAMEL_BOT_APP_ID', // #1290: canary-watch's wake and breaker issue
    'secrets.CHESAMEL_BOT_PRIVATE_KEY',
    'secrets.SLACK_BOT_TOKEN', // #1290: its one #web-pm post for a breaker
    'secrets.CHESAMEL_BOT_APP_ID',
    'secrets.CHESAMEL_BOT_PRIVATE_KEY',
    'secrets.SLACK_BOT_TOKEN',
    'secrets.SLACK_BOT_TOKEN', // #972: slack-due's skills update check
    'secrets.SLACK_SIGNING_SECRET', // #1164: the slack job checks Slack's signature first
    'secrets.SLACK_BOT_TOKEN', // #1164: its one line to #web-pm on a refusal
    'secrets.CHESAMEL_BOT_APP_ID',
    'secrets.CHESAMEL_BOT_PRIVATE_KEY',
    'secrets.SLACK_BOT_TOKEN', // #1164: the replay check's one line to #web-pm
    'secrets.CHESAMEL_RECORDS_APP_ID', // #1131: the slack job's records step, the one place it is read
    'secrets.CHESAMEL_RECORDS_PRIVATE_KEY',
    'secrets.SLACK_BOT_TOKEN',
    'secrets.CHESAMEL_BOT_APP_ID', // #1295: the health job's poke
    'secrets.CHESAMEL_BOT_PRIVATE_KEY',
    'secrets.SLACK_BOT_TOKEN', // #1295: its one #web-pm post
  ]);
  expect(disp).not.toMatch(/head\.(sha|ref)|npm (ci|install)|checks: write|permission-checks/);
});

test('workflows: the Developer starts only from workflow_dispatch, with its caps and a token without Checks', () => {
  const dev = yml('role-developer.yml');
  expect(dev).toMatch(/^on:\n {2}workflow_dispatch:\n/m);
  // Read in the `on:` block only: since #1161 the work job's permissions name `issues: read`.
  expect(dev.slice(dev.indexOf('\non:'), dev.indexOf('\npermissions:'))).not.toMatch(/^\s+(pull_request|pull_request_target|issues|issue_comment):/m);
  // #1289: a canary has no ticket, so it has its own group, and caps of 20 turns and 10 minutes.
  expect(dev).toContain("group: ${{ inputs.mode == 'canary' && format('canary-{0}', github.workflow) || format('ticket-{0}', inputs.ticket) }}");
  expect(dev).toMatch(/timeout-minutes: 120/);
  expect(dev).toContain("--max-turns ${{ inputs.mode == 'canary' && 20 || 300 }}");
  expect(dev).toMatch(/--model \$\{\{ vars\.AGENT_MODEL \}\}/);
  expect(dev).toMatch(/allowed_bots: chesamel-bot,chesamel-maintainer,github-actions\n/);
  expect(dev).toMatch(/bot_name: chesamel-bot\[bot\]/);
  expect(dev).not.toMatch(/allowed_non_write_users/);
  // Only the rebase marker's token and (#1289) the canary's record have Checks write; the work job's doesn't.
  const work = dev.slice(dev.indexOf('  work:'), dev.indexOf('  report:'));
  expect(work).not.toMatch(/permission-checks|checks: write/);
  expect(dev.match(/permission-checks: write/g)).toHaveLength(2);
  // Every job that mints the bot's token is in the agents environment.
  for (const job of dev.split(/\n {2}(?=[a-z-]+:\n)/).filter((j) => j.includes('create-github-app-token'))) {
    expect(job).toMatch(/environment: agents/);
  }
});
