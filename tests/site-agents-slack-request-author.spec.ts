// #1247 (#1199 part 1, ADR-0019 decision 2 as narrowed on #1131): the
// `slack` job opens a Slack message's `slack-request` issue with
// chesamel-records' token, and every reader trusts only a `slack-request`
// chesamel-records opened. Every Role posts as chesamel-bot, so one
// chesamel-bot opened is anyone's: it starts no intake and counts nowhere.

import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { BOT, PROJECT_MANAGER, SLACK_REQUEST, SLACK_REQUEST_AUTHOR, isTrustedBody } from '../.github/agents/engine.ts';
import { RECORDS_LOGIN } from '../.github/agents/apps.ts';
import { coordinatorMode } from '../.github/agents/coordinator-rules.ts';
import { listedRequester, parsePeople, requestBody, parseChannels, type RequestRecord } from '../.github/agents/slack-intake.ts';
import { isSlackRequest as approvalIsSlackRequest } from '../.github/agents/slack-approval.ts';
import { isSlackRequest as agentsIsSlackRequest } from '../.github/agents/slack-approved.ts';
import { isSlackRequest as policyIsSlackRequest } from '../.github/policy/slack-approved.ts';
import { chainProblem } from '../.github/policy/slack-chain.ts';
import { overlapIneligible } from '../.github/agents/slack-overlap.ts';
import { leaverRequests } from '../.github/agents/slack-people.ts';
import { progressStep } from '../.github/agents/slack-split.ts';
import { parentSection } from '../.github/agents/context-rules.ts';
import { NO_REQUEST_TOKEN, openRequest } from '../.github/agents/slack-records.ts';

const RECORDS = 'chesamel-records[bot]';
const PEOPLE = parsePeople(readFileSync('.github/policy/people.json', 'utf8'));
const CHANNELS = parseChannels(readFileSync('.github/policy/channels.json', 'utf8'));
const PM_SLACK = 'U0CQALB9XJM';
const record: RequestRecord = {
  channel: CHANNELS[0].id,
  thread: '1765000000.000100',
  user: PM_SLACK,
  name: 'Jagpal',
  files: [],
  first: { channel: CHANNELS[0].id, thread: '1765000000.000100' },
  words: 'Make the hero blue.',
};
const BODY = requestBody(record, CHANNELS);
const CONFIRMED = `${BODY}\n\n<!-- slack-intake-state: {"stage":"confirmed","n":1} -->`;

test.describe('who opens a slack-request (#1247)', () => {
  test("it is chesamel-records, apps.ts's records login, never chesamel-bot", () => {
    expect(SLACK_REQUEST_AUTHOR).toBe(RECORDS);
    expect(SLACK_REQUEST_AUTHOR).toBe(RECORDS_LOGIN);
    expect(SLACK_REQUEST_AUTHOR).not.toBe(BOT);
  });

  test("the slack job's intake opens it through openRequest, never chesamel-bot's post('/issues')", () => {
    const src = readFileSync('.github/agents/slack-receive.ts', 'utf8');
    const intake = src.slice(src.indexOf('async function intake('), src.indexOf('async function handover('));
    expect(intake).toContain('await openRequest(requestTitle(record), requestBody(record, channels))');
    expect(src).not.toMatch(/post(<[^>]*>)?\('\/issues',/);
    // The token reaches the script as RECORDS_TOKEN from the slack job's records step only (site-agents-slack-records.spec.ts).
    expect(readFileSync('.github/workflows/dispatcher.yml', 'utf8')).toContain('RECORDS_TOKEN: ${{ steps.records.outputs.token }}');
  });
});

test.describe('openRequest (#1247)', () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetch = async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return Response.json({ number: 41 }, { status: 201 });
  };

  test("opens the issue with chesamel-records' token, labelled slack-request", async () => {
    calls.length = 0;
    expect(await openRequest('Slack request from Jagpal: Make the hero blue.', BODY, { token: 'rec-token', repo: 'o/r', fetch })).toEqual({ number: 41 });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://api.github.com/repos/o/r/issues');
    expect(calls[0].init.method).toBe('POST');
    expect((calls[0].init.headers as Record<string, string>).authorization).toBe('Bearer rec-token');
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ title: 'Slack request from Jagpal: Make the hero blue.', body: BODY, labels: [SLACK_REQUEST] });
  });

  test('refuses without the token (no fallback to chesamel-bot), and a body that is no request record', async () => {
    calls.length = 0;
    await expect(openRequest('t', BODY, { token: '', repo: 'o/r', fetch })).rejects.toThrow(NO_REQUEST_TOKEN);
    await expect(openRequest('t', 'Hello', { token: 'rec-token', repo: 'o/r', fetch })).rejects.toThrow(/not a Slack request's record/);
    await expect(openRequest('t', `quoted:\n${BODY}`, { token: 'rec-token', repo: 'o/r', fetch })).rejects.toThrow(/not a Slack request's record/);
    expect(calls).toHaveLength(0);
  });

  test('a refused call fails, naming chesamel-records', async () => {
    const refused = async () => new Response('Forbidden', { status: 403 });
    await expect(openRequest('t', BODY, { token: 'rec-token', repo: 'o/r', fetch: refused })).rejects.toThrow(/POST \/issues as chesamel-records\[bot\]: 403/);
  });
});

test.describe("a slack-request chesamel-bot opened starts no intake (#1247)", () => {
  const issue = (author: string) => ({ author, labels: [SLACK_REQUEST], body: BODY });
  const mode = (author: string) =>
    coordinatorMode({ author, labels: [SLACK_REQUEST], open: true, slackRequester: !!listedRequester(issue(author), PEOPLE, SLACK_REQUEST_AUTHOR) }, []);

  test("chesamel-records' starts the intake; chesamel-bot's, the Project Manager's and anyone else's start nothing", () => {
    expect(mode(RECORDS)).toBe('intake');
    for (const author of [BOT, PROJECT_MANAGER, 'someone']) expect(mode(author), author).toBeNull();
    // Even told its Requester is listed, chesamel-bot's starts nothing.
    expect(coordinatorMode({ author: BOT, labels: [SLACK_REQUEST], open: true, slackRequester: true }, [])).toBeNull();
    expect(coordinatorMode({ author: BOT, labels: [SLACK_REQUEST], open: true, slackRequester: true, slackStage: 'confirmed' }, [])).toBeNull();
  });

  test("the dispatcher's gate and the Coordinator's context and apply ask for SLACK_REQUEST_AUTHOR", () => {
    const dispatch = readFileSync('.github/agents/dispatch.ts', 'utf8');
    expect(dispatch).toContain('people, SLACK_REQUEST_AUTHOR);');
    expect(dispatch).not.toMatch(/listedRequester\([^)]*\), people, BOT\)/);
    const context = readFileSync('.github/agents/coordinator-context.ts', 'utf8');
    expect(context).toContain("const slack = labels(issue).includes(SLACK_REQUEST) && author === SLACK_REQUEST_AUTHOR && mode !== 'check';");
    expect(context).toContain('people, SLACK_REQUEST_AUTHOR) : null;');
    const apply = readFileSync('.github/agents/coordinator-apply.ts', 'utf8');
    expect(apply).toContain('const record = issue.user?.login === SLACK_REQUEST_AUTHOR ? parseRequest(issue.body) : null;');
  });
});

test.describe('every caller of isSlackRequest() trusts only chesamel-records (#1247)', () => {
  const parent = (author: string) => ({ labels: [SLACK_REQUEST], author });

  test('all three copies: chesamel-records yes; chesamel-bot, the Project Manager and anyone else no', () => {
    for (const is of [approvalIsSlackRequest, agentsIsSlackRequest, policyIsSlackRequest]) {
      expect(is(parent(RECORDS))).toBe(true);
      for (const author of [BOT, PROJECT_MANAGER, 'someone']) expect(is(parent(author)), author).toBe(false);
      expect(is({ labels: [], author: RECORDS })).toBe(false);
      expect(is(null)).toBe(false);
    }
  });

  test('each caller passes the parent issue\'s own author, so the rule above decides', () => {
    const callers: Record<string, RegExp> = {
      '.github/agents/follow-ups-github.ts': /isSlackRequest\(\{ labels: issue\.labels\.map\(\(l\) => l\.name\), author: issue\.user\?\.login \?\? '' \}\)/,
      '.github/agents/pr-check-apply.ts': /isSlackRequest\(\{ labels: labels\(parent\), author: parent\.user\?\.login \?\? '' \}\)/,
      '.github/agents/pr-check-context.ts': /isSlackRequest\(\{ labels: labels\(parent\), author: parent\.user\?\.login \?\? '' \}\)/,
      '.github/agents/slack-live.ts': /isSlackRequest\(\{ labels: labels\(parent\), author: parent\.user\?\.login \?\? '' \}\)/,
      '.github/agents/slack-undo-run.ts': /isSlackRequest\(\{ labels: labels\(parent\), author: parent\.user\?\.login \?\? '' \}\)/,
      '.github/agents/verdict.ts': /isSlackRequest\(parent \? \{ labels: labels\(parent\), author: parent\.user\?\.login \?\? '' \} : null\)/,
      '.github/policy/run.ts': /isSlackRequest\(\{ labels: parent\.labels\.nodes\.map\(\(l\) => l\.name\), author \}\)/,
    };
    for (const [file, re] of Object.entries(callers)) expect(readFileSync(file, 'utf8'), file).toMatch(re);
  });

  test("the Policy check's chain: a request chesamel-bot opened carries no record of the conversation", () => {
    expect(chainProblem({ labels: [SLACK_REQUEST], author: RECORDS, body: CONFIRMED })).toBeNull();
    expect(chainProblem({ labels: [SLACK_REQUEST], author: BOT, body: CONFIRMED })).toMatch(/not opened by chesamel-records \(written by chesamel-bot\[bot\]\)/);
  });
});

test.describe("the other readers of a request's author (#1247)", () => {
  test('an overlap, a leaver hand-over and a progress reply count only chesamel-records\' requests', () => {
    const other = (author: string) => ({ number: 2, open: true, author, labels: [SLACK_REQUEST], user: PM_SLACK, stage: 'confirmed', children: [] });
    expect(overlapIneligible(other(RECORDS), 1)).toBeNull();
    expect(overlapIneligible(other(BOT), 1)).toMatch(/isn't a Slack request chesamel-records\[bot\] wrote/);

    const open = (login: string) => ({ number: 5, title: 't', body: BODY, user: { login }, labels: [{ name: SLACK_REQUEST }] });
    expect(leaverRequests([open(RECORDS), open(BOT)], PM_SLACK, SLACK_REQUEST_AUTHOR).map((r) => r.number)).toEqual([5]);
    expect(leaverRequests([open(BOT)], PM_SLACK, SLACK_REQUEST_AUTHOR)).toEqual([]);

    const step = (author: string) =>
      progressStep({ label: 'needs-human', issue: { number: 9, labels: ['role:developer'], title: 't', author: BOT, body: '', open: true }, parent: { number: 5, labels: [SLACK_REQUEST], author, body: BODY, open: true }, botComments: [] }).do;
    expect(step(BOT)).toBe('skip');
    expect(step(RECORDS)).toBe('post');
  });

  test("a Role ticket reads its Slack request's body, chesamel-records' issue; chesamel-bot's stays hidden only when it isn't a request", () => {
    expect(isTrustedBody({ author: RECORDS, labels: [SLACK_REQUEST] })).toBe(true);
    expect(isTrustedBody({ author: RECORDS, labels: ['change-request'] })).toBe(false);
    expect(isTrustedBody({ author: BOT, labels: [] })).toBe(true);
    expect(isTrustedBody({ author: 'someone', labels: [SLACK_REQUEST] })).toBe(false);
    const p = (login: string) => ({ number: 5, title: 'Slack request from Jagpal', state: 'open' as const, body: BODY, user: { login }, labels: [{ name: SLACK_REQUEST }] });
    expect(parentSection(9, p(RECORDS), [], [])).toContain('Make the hero blue.');
    expect(parentSection(9, p('someone'), [], [])).toContain('(Body not shown: written by someone.)');
  });

  test("the slack job's own lookups, the reminders and the #web-pm items ask for SLACK_REQUEST_AUTHOR", () => {
    const src = (f: string) => readFileSync(f, 'utf8');
    expect(src('.github/agents/slack-receive.ts')).toContain('const ours = (i: Issue) => !i.pull_request && i.user?.login === SLACK_REQUEST_AUTHOR;');
    expect(src('.github/agents/slack-due.ts')).toContain('issue.user?.login !== SLACK_REQUEST_AUTHOR) continue;');
    expect(src('.github/agents/slack-pm-people.ts')).toContain('leaverRequests(issues, leaver, SLACK_REQUEST_AUTHOR)');
    expect(src('.github/agents/slack-pm-post.ts')).not.toMatch(/login === BOT && labels\(parent\)\.includes\(SLACK_REQUEST\)/);
    expect(src('.github/agents/dispatch.ts')).not.toMatch(/login === BOT && labels\(parent\)\.includes\(SLACK_REQUEST\)/);
    expect(src('.github/agents/pr-check-context.ts')).toContain('people, SLACK_REQUEST_AUTHOR))');
  });
});
