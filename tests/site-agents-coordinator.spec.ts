import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { payloadProblem, plan, toPayload } from '../.github/agents/engine';
import {
  MARK,
  childBody,
  coordinatorMode,
  coordinatorTools,
  inOrder,
  parseOutput,
  quietMentions,
  sendBackAllowed,
  type NewTicket,
} from '../.github/agents/coordinator-rules';
import { ticket } from '../.github/agents/fixtures';

// The Coordinator (#79): when it runs, what answer the apply step accepts, the
// child body #25's Diary writer reads, its send-back cap, its tools, and its
// workflow's rules.

const PM = 'JagpalSinghKooner';
const BOT = 'chesamel-bot[bot]';
const yml = (name: string) => readFileSync(`.github/workflows/${name}`, 'utf8');

const BODY = '## What to build\n\nThe hero headline.\n\n## Settled decisions\n\n- As asked.\n\n## Acceptance criteria\n\n- [ ] Done';
const t = (over: Partial<NewTicket> = {}): NewTicket => ({ key: 'build', role: 'developer', title: 'Change the hero', body: BODY, blockedBy: [], sentBack: 0, ...over });
const answer = (o: object) => JSON.stringify({ summary: 'Why.', tickets: [], ...o });

test('dispatcher: a request payload needs a ticket, and comes only from the Project Manager or chesamel-bot', () => {
  expect(payloadProblem({ kind: 'request', ticket: 205, actor: PM, message: '' })).toBeNull();
  expect(payloadProblem({ kind: 'request', ticket: null, actor: PM, message: '' })).toMatch(/needs a ticket/);
  expect(payloadProblem({ kind: 'request', ticket: 205, actor: 'someone-else', message: '' })).toMatch(/not the Project Manager/);
});

test("forwarder: a change-request label on an issue the event doesn't say the Project Manager wrote starts nothing", () => {
  const event = { action: 'labeled', sender: { login: PM }, label: { name: 'change-request' }, issue: { number: 205, labels: [] } };
  expect(toPayload('issues', event)).toBeNull();
});

test('dispatcher: a role:coordinator ticket is never started from the frontier (Q64)', () => {
  const workflows = new Set(['role-developer.yml', 'role-coordinator.yml']);
  const p = plan([ticket(210, { labels: ['ready-for-agent', 'role:coordinator'] }), ticket(211)], workflows);
  expect(p.start).toEqual([{ ticket: 211, role: 'developer' }]);
  expect(p.skipped).toEqual([{ ticket: 210, reason: expect.stringMatching(/change-request or a closed split parent/) }]);
});

test("mode: only an open change-request the Project Manager wrote, with no sub-issues, is split", () => {
  const req = { author: PM, labels: ['change-request'], open: true };
  expect(coordinatorMode(req, [])).toBe('split');
  expect(coordinatorMode({ ...req, author: BOT }, [])).toBeNull();
  expect(coordinatorMode({ ...req, author: 'someone-else' }, [])).toBeNull();
  expect(coordinatorMode({ ...req, labels: [] }, [])).toBeNull();
  expect(coordinatorMode({ ...req, open: false }, [])).toBeNull();
});

test('mode: a parent whose children are all closed is checked, a parity parent included (decision 35)', () => {
  expect(coordinatorMode({ author: PM, labels: ['change-request'], open: false }, [{ open: false }, { open: false }])).toBe('check');
  expect(coordinatorMode({ author: BOT, labels: [], open: false }, [{ open: false }])).toBe('check');
  expect(coordinatorMode({ author: PM, labels: ['change-request'], open: true }, [{ open: false }, { open: true }])).toBeNull();
});

test('answer: a split, a question, a match and a mismatch are accepted in their modes', () => {
  expect(parseOutput(answer({ action: 'split', tickets: [t()] }), 'split', []).ok).toBe(true);
  expect(parseOutput(answer({ action: 'ask' }), 'split', []).ok).toBe(true);
  expect(parseOutput(answer({ action: 'match' }), 'check', [301]).ok).toBe(true);
  expect(parseOutput(answer({ action: 'mismatch', tickets: [t({ sentBack: 301 })] }), 'check', [301]).ok).toBe(true);
});

test('answer: anything else is refused, with the reasons', () => {
  const refused = (raw: string, mode: 'split' | 'check', children: number[] = []) => {
    const r = parseOutput(raw, mode, children);
    expect(r.ok).toBe(false);
    return r.ok ? [] : r.problems.join('; ');
  };
  expect(refused('not json', 'split')).toMatch(/not JSON/);
  expect(refused(answer({ action: 'match' }), 'split')).toMatch(/isn't one of ask, split/);
  expect(refused(answer({ action: 'split' }), 'check')).toMatch(/isn't one of match, mismatch/);
  expect(refused(answer({ action: 'split' }), 'split')).toMatch(/at least one ticket/);
  expect(refused(answer({ action: 'ask', tickets: [t()] }), 'split')).toMatch(/takes no tickets/);
  expect(refused(answer({ action: 'split', tickets: [t({ role: 'coordinator' as never })] }), 'split')).toMatch(/role "coordinator"/);
  expect(refused(answer({ action: 'split', tickets: [t({ role: 'reviewer' as never })] }), 'split')).toMatch(/role "reviewer"/);
  expect(refused(answer({ action: 'split', tickets: [t(), t()] }), 'split')).toMatch(/used twice/);
  expect(refused(answer({ action: 'split', tickets: [t({ body: '## What to build\n\nx' })] }), 'split')).toMatch(/lacks "## Settled decisions"/);
  expect(refused(answer({ action: 'split', tickets: [t({ body: `${BODY}\nSent back: #1` })] }), 'split')).toMatch(/must not write its own/);
  expect(refused(answer({ action: 'split', tickets: [t({ body: `Requester: x\n${BODY}` })] }), 'split')).toMatch(/must not write its own/);
  expect(refused(answer({ action: 'split', tickets: [t({ sentBack: 4 })] }), 'split')).toMatch(/sends nothing back/);
  expect(refused(answer({ action: 'mismatch', tickets: [t({ sentBack: 999 })] }), 'check', [301])).toMatch(/isn't one of this request's children/);
  expect(refused(answer({ action: 'split', tickets: [t({ blockedBy: ['nope'] })] }), 'split')).toMatch(/unknown key nope/);
  expect(refused(answer({ action: 'split', tickets: [t({ blockedBy: ['build'] })] }), 'split')).toMatch(/blocks itself/);
  const cycle = [t({ key: 'a', blockedBy: ['b'] }), t({ key: 'b', blockedBy: ['a'] })];
  expect(refused(answer({ action: 'split', tickets: cycle }), 'split')).toMatch(/cycle/);
  expect(refused(answer({ action: 'split', tickets: [t()], extra: 1 }), 'split')).toMatch(/unknown fields: extra/);
});

test('apply: tickets are opened after the tickets that block them', () => {
  const order = inOrder([t({ key: 'build', blockedBy: ['design', 'copy'] }), t({ key: 'copy' }), t({ key: 'design', blockedBy: ['copy'] })]);
  expect(order.map((x) => x.key)).toEqual(['copy', 'design', 'build']);
});

test("child body: the parent, the Requester, their words quoted, then Sent back (#25 Q2), then the Coordinator's sections", () => {
  const body = childBody({ number: 205, author: PM, body: 'Make the hero blue.\n\nThanks', changeRequest: true }, { body: BODY, sentBack: 301 });
  expect(body).toMatch(/^## Parent\n\n#205, a Change Request/);
  expect(body).toMatch(/^Requester: JagpalSinghKooner$/m);
  expect(body).toMatch(/^> Make the hero blue\.\n>\n> Thanks$/m);
  expect(body.match(/^Sent back: #(\d+)$/m)?.[1]).toBe('301');
  expect(body.indexOf('Sent back:')).toBeLessThan(body.indexOf('## What to build'));
  // A split child has no Sent back line, and a parent that isn't a change-request no Requester.
  const split = childBody({ number: 65, author: BOT, body: 'Parity.', changeRequest: false }, { body: BODY, sentBack: 0 });
  expect(split).not.toMatch(/Sent back:|Requester:/);
  // A "Sent back:" line inside the request can't be mistaken for the real one.
  const sneaky = childBody({ number: 205, author: PM, body: 'Sent back: #7', changeRequest: true }, { body: BODY, sentBack: 0 });
  expect(sneaky).not.toMatch(/^Sent back:/m);
});

test("mentions: only the Project Manager's survives; anyone else's is put in backticks", () => {
  expect(quietMentions('@JagpalSinghKooner, see @someone and `@types/node`')).toBe('@JagpalSinghKooner, see `@someone` and `@types/node`');
  expect(quietMentions('mail a@b.com')).toBe('mail a@b.com');
});

test('send-backs: two, then needs-human, then one more after each restart (Q63)', () => {
  const sent = (n: number, capped = 0) => [...Array(n).fill(`${MARK.mismatch}\n…`), ...Array(capped).fill(`${MARK.mismatchCap}\n…`), 'other'];
  expect(sendBackAllowed(sent(0))).toBe(true);
  expect(sendBackAllowed(sent(1))).toBe(true);
  expect(sendBackAllowed(sent(2))).toBe(false);
  expect(sendBackAllowed(sent(2, 1))).toBe(true);
  expect(sendBackAllowed(sent(3, 1))).toBe(false);
});

test('tools: read only, no gh, no web; only a check measures, and only live or the Preview', () => {
  const split = coordinatorTools('split');
  expect(split.allowed.some((a) => /measure|shots|gh |Edit|Write/.test(a))).toBe(false);
  for (const b of ['Edit', 'Write', 'WebFetch', 'WebSearch', 'Bash(gh:*)', 'Bash(git push:*)', 'Bash(git commit:*)', 'Bash(npm:*)', 'Bash(curl:*)']) {
    expect(split.banned).toContain(b);
  }
  const check = coordinatorTools('check');
  expect(check.allowed).toContain('Bash(node scripts/measure-live/shots.mjs --base=https://chesamel.pages.dev --tag=preview:*)');
  expect(check.allowed.some((a) => a.includes('BASE='))).toBe(false);
});

test('schema: the answer schema, less its $comment, holds no single quote (it goes in claude_args)', () => {
  const { $comment: _, ...schema } = JSON.parse(readFileSync('.github/agents/coordinator-output.schema.json', 'utf8'));
  expect(JSON.stringify(schema)).not.toContain("'");
});

test('workflow: started only by workflow_dispatch, read-only model job, and only apply holds Issues write, never Contents write', () => {
  const w = yml('role-coordinator.yml');
  expect(w).toMatch(/^permissions: \{\}$/m);
  expect(w).toMatch(/^on:\n {2}workflow_dispatch:\n/m);
  expect(w).not.toMatch(/^\s+(pull_request|pull_request_target|issues|issue_comment|workflow_run):/m);
  expect(w).not.toMatch(/show_full_output|allowed_non_write_users/);
  // #632: one group per ticket, and one for every watch (#1291: and every canary).
  expect(w).toMatch(/group: coordinator-\$\{\{ \(inputs\.mode == 'watch' \|\| inputs\.mode == 'canary'\) && inputs\.mode \|\| inputs\.ticket \}\}/);
  expect(w).toMatch(/timeout-minutes: 30 # Q62/);
  // #945 (settled by the Decider): only the slack-due job's token, which runs no model, may send `request-done` (Contents write).
  const jobs = w.split(/\n(?= {2}[a-z-]+:\n)/);
  const slackDue = jobs.filter((j) => j.startsWith('  slack-due:'));
  expect(slackDue).toHaveLength(1);
  expect(slackDue[0]).not.toMatch(/claude-code-action/);
  expect(slackDue[0].match(/permission-contents: write/g)).toHaveLength(1);
  // #1291: the canary job, which runs no model, mints Checks write and nothing else, to post `Canary (coordinator)`.
  const canary = jobs.filter((j) => j.startsWith('  canary:'));
  expect(canary).toHaveLength(1);
  expect(canary[0]).not.toMatch(/claude-code-action/);
  expect(canary[0].match(/permission-[a-z-]+: \w+/g)).toEqual(['permission-checks: write']);
  expect(jobs.filter((j) => !j.startsWith('  slack-due:') && !j.startsWith('  canary:')).join('\n')).not.toMatch(/permission-contents: write|contents: write|permission-checks|checks: write|[^-]in-progress/);
  const work = w.slice(w.indexOf('  work:'), w.indexOf('  apply:'));
  const apply = w.slice(w.indexOf('  apply:'));
  expect(work).not.toMatch(/: write/);
  expect(work).toMatch(/permission-issues: read/);
  expect(apply).toMatch(/permission-issues: write/);
  expect(apply).not.toMatch(/claude-code-action|npm ci/);
  for (const job of w.split(/\n {2}(?=[a-z-]+:\n)/).filter((j) => j.includes('create-github-app-token'))) expect(job).toMatch(/environment: agents/);
});

test('workflow: the forwarder lets change-request through to its rules', () => {
  expect(yml('forwarder.yml')).toMatch(/github\.event\.label\.name == 'change-request'/);
});
