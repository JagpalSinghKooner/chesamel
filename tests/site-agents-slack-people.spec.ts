// #971 (ADR-0016 decision 38, Q32 and Q44): the people list from #web-pm.
// The Project Manager types "add @Priya", "add @Priya as content editor" or
// "remove @Sam" there; the change is made to .github/policy/people.json as a
// pull request that waits for their Approve in #web-pm (#1046), a leaver's
// open requests pass to them as Requester (Q32, decision 32), and nobody else
// may. Pure rules from .github/agents/slack-people.ts, then slack-receive.ts
// against a stand-in GitHub and Slack, and the slack job's token.

import { test, expect } from '@playwright/test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { parse } from 'yaml';
import { BOT, SLACK_REQUEST_AUTHOR } from '../.github/agents/engine.ts';
import { parseChannels, parsePeople, parseRequest, requestBody, type Person } from '../.github/agents/slack-intake.ts';
import {
  HANDED_TO_PM_MARK,
  PEOPLE_BRANCH,
  PEOPLE_PATH,
  PEOPLE_REPLY,
  firstNameOf,
  handedToPmComment,
  leaverRequests,
  parsePeopleCommand,
  peopleChange,
  peoplePr,
  renderPeople,
} from '../.github/agents/slack-people.ts';
import { withRequester } from '../.github/agents/slack-handover.ts';

const PEOPLE_TEXT = readFileSync('.github/policy/people.json', 'utf8');
const people = parsePeople(PEOPLE_TEXT);
const channels = parseChannels(readFileSync('.github/policy/channels.json', 'utf8'));
const PM = people.find((p) => p.kind === 'Project Manager')!;
const WEB_PM = channels.find((c) => c.kind === 'project-manager')!.id;
const REQUEST_CHANNEL = channels.find((c) => c.kind === 'request')!.id;
const PRIYA = 'U0PRIYA0001';
const SAM = 'U0SAM000001';
const THREAD = '1765100000.000100';
const sam: Person = { slack: SAM, name: 'Sam', kind: 'Requester' };

test.describe('the commands (#971)', () => {
  test('"add @Priya" makes a Requester, "as content editor" the other kind, "remove @Sam" removes', () => {
    expect(parsePeopleCommand(`add <@${PRIYA}>`)).toEqual({ do: 'add', user: PRIYA, kind: 'Requester' });
    expect(parsePeopleCommand(`Add <@${PRIYA}|priya> as content editor.`)).toEqual({ do: 'add', user: PRIYA, kind: 'Content Editor' });
    expect(parsePeopleCommand(`add <@${PRIYA}> as a Requester`)).toEqual({ do: 'add', user: PRIYA, kind: 'Requester' });
    expect(parsePeopleCommand(`remove <@${SAM}>`)).toEqual({ do: 'remove', user: SAM });
  });

  test('an add or remove the bot can\'t read gets help; anything else is no command', () => {
    expect(parsePeopleCommand('add @Priya')).toEqual({ do: 'help' });
    expect(parsePeopleCommand(`add <@${PRIYA}> as project manager`)).toEqual({ do: 'help' });
    expect(parsePeopleCommand(`remove <@${SAM}> and <@${PRIYA}>`)).toEqual({ do: 'help' });
    expect(parsePeopleCommand('add the new footer to the blog')).toBeNull();
    expect(parsePeopleCommand('Use the blue one')).toBeNull();
  });

  test('the command is registered in #web-pm with one import and one entry (github.ts needs the job\'s env, so it is read, not imported)', () => {
    const src = readFileSync('.github/agents/slack-pm-receive.ts', 'utf8');
    expect(src).toContain("import { PEOPLE_COMMANDS } from './slack-pm-people.ts';");
    expect(src).toMatch(/export const PM_COMMANDS: PmCommand\[\] = \[[^\]]*\.\.\.PEOPLE_COMMANDS/);
  });
});

test.describe('the change to people.json (#971)', () => {
  test('an add appends the person; an add of someone listed with another kind changes their kind', () => {
    const added = peopleChange(people, { do: 'add', user: PRIYA, kind: 'Requester' }, 'Priya');
    expect(added).toMatchObject({ do: 'change' });
    if (added.do !== 'change') throw new Error();
    expect(added.people).toEqual([...people, { slack: PRIYA, name: 'Priya', kind: 'Requester' }]);
    const again = peopleChange(added.people, { do: 'add', user: PRIYA, kind: 'Content Editor' }, 'Priya');
    if (again.do !== 'change') throw new Error();
    expect(again.people.at(-1)).toEqual({ slack: PRIYA, name: 'Priya', kind: 'Content Editor' });
    expect(again.line).toBe('Priya becomes a Content Editor');
    expect(added.line).toBe('Add Priya as a Requester');
  });

  test("a key in people.json this can't keep is refused, never dropped", () => {
    expect(() => renderPeople('{ "people": [], "extra": 1 }', people)).toThrow(/extra/);
  });

  test('nothing changes for someone already listed as that kind, a remove of someone not listed, or the Project Manager', () => {
    const list = [...people, sam];
    expect(peopleChange(list, { do: 'add', user: SAM, kind: 'Requester' }, 'Sam')).toMatchObject({ do: 'reply', text: expect.stringContaining('already') });
    expect(peopleChange(people, { do: 'remove', user: SAM }, null)).toMatchObject({ do: 'reply', text: expect.stringContaining("isn't on") });
    expect(peopleChange(people, { do: 'remove', user: PM.slack }, null)).toMatchObject({ do: 'reply', text: expect.stringContaining('Project Manager') });
    expect(peopleChange(people, { do: 'add', user: PM.slack, kind: 'Requester' }, 'X')).toMatchObject({ do: 'reply', text: expect.stringContaining('Project Manager') });
    expect(peopleChange(people, { do: 'add', user: PRIYA, kind: 'Requester' }, null)).toMatchObject({ do: 'reply', text: expect.stringContaining('name') });
  });

  test('a remove drops the person', () => {
    const r = peopleChange([...people, sam], { do: 'remove', user: SAM }, null);
    if (r.do !== 'change') throw new Error();
    expect(r.people).toEqual(people);
  });

  test("rendering keeps the file's own shape: the list unchanged gives the same bytes, and parses back", () => {
    expect(renderPeople(PEOPLE_TEXT, people)).toBe(PEOPLE_TEXT);
    const out = renderPeople(PEOPLE_TEXT, [...people, sam]);
    expect(parsePeople(out)).toEqual([...people, sam]);
    expect(out).toContain(`    { "slack": "${SAM}", "name": "Sam", "kind": "Requester" }\n  ]`);
  });

  test("the first name comes from Slack's profile, first word only, letters only", () => {
    expect(firstNameOf({ profile: { first_name: 'Priya' }, real_name: 'Priya Shah' })).toBe('Priya');
    expect(firstNameOf({ real_name: 'Sam O\'Neil' })).toBe('Sam');
    expect(firstNameOf({ profile: { first_name: '  ', real_name: 'Anne-Marie Lee' } })).toBe('Anne-Marie');
    expect(firstNameOf({ profile: { first_name: '<@U1>' } })).toBeNull();
    expect(firstNameOf({ profile: { first_name: 'Dr.' }, real_name: 'Priya Shah' })).toBe('Priya');
    expect(firstNameOf({ is_bot: true, real_name: 'Bot' })).toBeNull();
    expect(firstNameOf({ deleted: true, real_name: 'Gone' })).toBeNull();
    expect(firstNameOf({})).toBeNull();
  });

  test("the pull request names every change against main, with the Project Manager's summary first", () => {
    const pr = peoplePr(people, [...people, { slack: PRIYA, name: 'Priya', kind: 'Content Editor' }]);
    expect(pr.title).toBe('People list: add Priya');
    expect(pr.body.startsWith('## For the Project Manager\n')).toBe(true);
    expect(pr.body).toContain(`- Add Priya (\`${PRIYA}\`) as a Content Editor`);
    expect(pr.body).not.toMatch(/^Ticket: #/m);
    const both = peoplePr([...people, sam], [...people, { slack: PRIYA, name: 'Priya', kind: 'Requester' }]);
    expect(both.title).toBe('People list: add Priya, remove Sam');
    expect(both.body).toContain(`- Remove Sam (\`${SAM}\`)`);
    const kind = peoplePr([...people, sam], [...people, { ...sam, kind: 'Content Editor' }]);
    expect(kind.body).toContain(`- Sam (\`${SAM}\`) becomes a Content Editor`);
    expect(peoplePr(people, people).changes).toBe(0);
  });
});

test.describe("a leaver's open requests (#971)", () => {
  const record = (n: number, user: string, author = SLACK_REQUEST_AUTHOR) => ({
    number: n,
    title: `Slack request from X: thing ${n}`,
    user: { login: author },
    labels: [{ name: 'slack-request' }],
    body: requestBody({ channel: REQUEST_CHANNEL, thread: THREAD, user, name: 'X', files: [], first: { channel: REQUEST_CHANNEL, thread: THREAD }, words: 'w' }, channels),
  });

  test("finds only chesamel-records' open records for that person (#1247)", () => {
    const issues = [record(1, SAM), record(2, PRIYA), record(3, SAM, 'someone'), { ...record(4, SAM), pull_request: {} }, record(5, SAM, BOT)];
    expect(leaverRequests(issues, SAM, SLACK_REQUEST_AUTHOR)).toEqual([{ number: 1, title: 'Slack request from X: thing 1', channel: REQUEST_CHANNEL, thread: THREAD, body: issues[0].body }]);
  });

  test('Q32: each passes to the Project Manager, who counts as its Requester; only the marker changes', () => {
    const before = `${record(1, SAM).body}\n## Request Summary\n\nkept as it is\n`;
    const after = withRequester(before, PM);
    expect(parseRequest(after)).toMatchObject({ user: PM.slack, name: PM.name, channel: REQUEST_CHANNEL, thread: THREAD, words: 'w' });
    expect(after.replace(/^<!-- slack-request: .* -->$/m, '')).toBe(before.replace(/^<!-- slack-request: .* -->$/m, ''));
    expect(() => withRequester('no marker', PM)).toThrow();
  });

  test('the thread is told "<first name> has this now", from people.json, and the issue records why', () => {
    expect(PEOPLE_REPLY.handedToPm(PM.name)).toBe(`${PM.name} has this now.`);
    const c = handedToPmComment({ from: 'Sam', pm: PM.name });
    expect(c.startsWith(HANDED_TO_PM_MARK)).toBe(true);
    expect(c).toContain(`${PM.name} now counts as the Requester`);
    expect(c).toContain('ADR-0016 decisions 32 and 38');
  });
});

// ---------------------------------------------------------------- slack-receive.ts, against a stand-in GitHub and Slack

type Route = { match: string; method?: string; body: unknown; status?: number };
type Call = { method: string; url: string; body: string };

function receive(o: { user: string; text: string }, routes: Route[], slack: Record<string, unknown> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'slack-people-'));
  try {
    const log = join(dir, 'calls.jsonl');
    const stub = join(dir, 'stub.mjs');
    writeFileSync(
      stub,
      `import { appendFileSync } from 'node:fs';
const routes = ${JSON.stringify(routes)};
const slack = ${JSON.stringify(slack)};
globalThis.setTimeout = ((orig) => (fn, ms, ...a) => orig(fn, 0, ...a))(globalThis.setTimeout);
globalThis.fetch = async (url, init = {}) => {
  const method = init.method ?? 'GET';
  appendFileSync(${JSON.stringify(log)}, JSON.stringify({ method, url: String(url), body: init.body ? String(init.body) : '' }) + '\\n');
  if (String(url).startsWith('https://slack.com/')) {
    const m = String(url).split('/').pop();
    return new Response(JSON.stringify(slack[m] ?? { ok: true, ts: '1.2' }), { status: 200, headers: { 'content-type': 'application/json' } });
  }
  const r = routes.find((r) => String(url).includes(r.match) && (r.method ?? 'GET') === method);
  if (!r) return new Response(method === 'GET' ? '[]' : '{}', { status: method === 'GET' ? 200 : 201, headers: { 'content-type': 'application/json' } });
  return new Response(JSON.stringify(r.body), { status: r.status ?? 200, headers: { 'content-type': 'application/json' } });
};
`,
    );
    const event = join(dir, 'event.json');
    writeFileSync(
      event,
      JSON.stringify({
        sender: { login: 'chesamel-slack[bot]' },
        client_payload: { kind: 'slack', ticket: null, actor: 'chesamel-slack[bot]', message: o.text, slack: { channel: WEB_PM, thread: THREAD, user: o.user, files: [], reply: false } },
      }),
    );
    const res = spawnSync(process.execPath, ['--import', stub, resolve('.github/agents/slack-receive.ts')], {
      env: { PATH: process.env.PATH, GITHUB_REPOSITORY: 'o/r', GITHUB_TOKEN: 'bot', SLACK_BOT_TOKEN: 'xoxb', GITHUB_EVENT_PATH: event, JOB_TOKEN: 'job' },
      encoding: 'utf8',
    });
    let calls: Call[] = [];
    try {
      calls = readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
    } catch {}
    return { status: res.status, out: `${res.stdout}${res.stderr}`, calls };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const short = (c: Call) => `${c.method} ${c.url.replace('https://api.github.com/repos/o/r', '')}`;
const writes = (calls: Call[]) => calls.filter((c) => c.method !== 'GET' && !c.url.includes('slack.com'));
const slackPosts = (calls: Call[]) => calls.filter((c) => c.url.endsWith('chat.postMessage')).map((c) => JSON.parse(c.body).text as string);
const file = (text: string) => ({ content: Buffer.from(text).toString('base64'), sha: 'blob1', encoding: 'base64' });
const MAIN = { object: { sha: 'c'.repeat(40) } };
const userInfo = { 'users.info': { ok: true, user: { id: PRIYA, real_name: 'Priya Shah', profile: { first_name: 'Priya' } } } };

test.describe('slack-receive.ts in #web-pm (#971)', () => {
  test('"add @Priya" with no pull request open makes the branch from main, commits people.json and opens the pull request', () => {
    const r = receive({ user: PM.slack, text: `add <@${PRIYA}>` }, [
      { match: `/pulls?state=open&head=o:${PEOPLE_BRANCH}`, body: [] },
      { match: '/git/ref/heads/main', body: MAIN },
      { match: `/git/ref/heads/${PEOPLE_BRANCH}`, body: { message: 'Not Found' }, status: 404 },
      { match: `/contents/${PEOPLE_PATH}?ref=`, body: file(PEOPLE_TEXT) },
      { match: '/pulls', method: 'POST', body: { number: 120, html_url: 'https://github.com/o/r/pull/120' } },
    ], userInfo);
    expect(r.status, r.out).toBe(0);
    const w = writes(r.calls);
    expect(w.map(short)).toEqual(['POST /git/refs', `PUT /contents/${PEOPLE_PATH}`, 'POST /pulls']);
    expect(JSON.parse(w[0].body)).toEqual({ ref: `refs/heads/${PEOPLE_BRANCH}`, sha: MAIN.object.sha });
    const put = JSON.parse(w[1].body);
    expect(put).toMatchObject({ branch: PEOPLE_BRANCH, sha: 'blob1' });
    expect(parsePeople(Buffer.from(put.content, 'base64').toString('utf8'))).toEqual([...people, { slack: PRIYA, name: 'Priya', kind: 'Requester' }]);
    expect(put.message).not.toMatch(/claude|co-authored/i);
    const pull = JSON.parse(w[2].body);
    expect(pull).toMatchObject({ head: PEOPLE_BRANCH, base: 'main', title: 'People list: add Priya' });
    // Nothing merges or approves from Slack, and the bot adds nobody to a channel (Q44).
    expect(r.calls.some((c) => /\/merge|\/reviews|conversations\.invite/.test(c.url))).toBe(false);
    const posts = slackPosts(r.calls);
    expect(posts).toHaveLength(1);
    expect(posts[0]).toContain('pull request #120');
    expect(posts[0]).toContain('it waits for your Approve on its own item here');
    expect(posts[0]).toContain('Slack channels yourself');
  });

  test('a second change goes on the open pull request, which is retitled from main', () => {
    const branchText = renderPeople(PEOPLE_TEXT, [...people, { slack: PRIYA, name: 'Priya', kind: 'Requester' }]);
    const r = receive({ user: PM.slack, text: `add <@${SAM}> as content editor` }, [
      { match: `/pulls?state=open&head=o:${PEOPLE_BRANCH}`, body: [{ number: 120, html_url: 'https://github.com/o/r/pull/120', head: { ref: PEOPLE_BRANCH } }] },
      { match: `/contents/${PEOPLE_PATH}?ref=`, body: file(branchText) },
    ], { 'users.info': { ok: true, user: { id: SAM, real_name: 'Sam Jones', profile: { first_name: 'Sam' } } } });
    expect(r.status, r.out).toBe(0);
    const w = writes(r.calls);
    expect(w.map(short)).toEqual([`PUT /contents/${PEOPLE_PATH}`, 'PATCH /pulls/120']);
    expect(JSON.parse(w[1].body).title).toBe('People list: add Priya, add Sam');
  });

  test('"remove @Sam" passes each open request of theirs to the Project Manager as its Requester, and each thread is told (Q32)', () => {
    const listed = renderPeople(PEOPLE_TEXT, [...people, sam]);
    const r = receive({ user: PM.slack, text: `remove <@${SAM}>` }, [
      { match: `/pulls?state=open&head=o:${PEOPLE_BRANCH}`, body: [] },
      { match: '/git/ref/heads/main', body: MAIN },
      { match: `/git/ref/heads/${PEOPLE_BRANCH}`, body: { object: { sha: 'd'.repeat(40) } } },
      { match: `/contents/${PEOPLE_PATH}?ref=`, body: file(listed) },
      { match: '/issues?state=open&labels=slack-request', body: [
        { number: 33, title: 'Slack request from Sam: new photo', user: { login: SLACK_REQUEST_AUTHOR }, labels: [{ name: 'slack-request' }], body: requestBody({ channel: REQUEST_CHANNEL, thread: THREAD, user: SAM, name: 'Sam', files: [], first: { channel: REQUEST_CHANNEL, thread: THREAD }, words: 'w' }, channels) },
      ] },
      { match: '/pulls', method: 'POST', body: { number: 121, html_url: 'https://github.com/o/r/pull/121' } },
    ], { 'chat.getPermalink': { ok: true, permalink: 'https://x.slack.com/archives/C/p1' } });
    expect(r.status, r.out).toBe(0);
    // A leftover branch from a closed pull request is reset to main first.
    const w = writes(r.calls);
    expect(w.map(short)).toEqual([`PATCH /git/refs/heads/${PEOPLE_BRANCH}`, `PUT /contents/${PEOPLE_PATH}`, 'POST /pulls', 'PATCH /issues/33', 'POST /issues/33/comments']);
    expect(JSON.parse(w[0].body)).toEqual({ sha: MAIN.object.sha, force: true });
    // The marker now names the Project Manager, so every later step reads them as the Requester.
    expect(parseRequest(JSON.parse(w[3].body).body)).toMatchObject({ user: PM.slack, name: PM.name });
    expect(JSON.parse(w[4].body).body.startsWith(HANDED_TO_PM_MARK)).toBe(true);
    const posted = r.calls.filter((c) => c.url.endsWith('chat.postMessage')).map((c) => JSON.parse(c.body) as { channel: string; thread_ts?: string; text: string });
    expect(posted).toHaveLength(3);
    // The request's own thread hears it.
    expect(posted[1]).toMatchObject({ channel: REQUEST_CHANNEL, thread_ts: THREAD, text: `${PM.name} has this now.` });
    // #web-pm gets the list, with links, and how to hand one on.
    expect(posted[2].channel).toBe(WEB_PM);
    expect(posted[2].text).toContain("Sam's 1 open request");
    expect(posted[2].text).toContain('https://github.com/o/r/issues/33');
    expect(posted[2].text).toContain('https://x.slack.com/archives/C/p1');
    expect(posted[2].text).toContain('handing this to');
    // Nothing is cancelled or closed.
    expect(w.some((c) => /"state":"closed"/.test(c.body))).toBe(false);
  });

  test("a change that leaves the list as main's closes the open pull request", () => {
    const branchText = renderPeople(PEOPLE_TEXT, [...people, { slack: PRIYA, name: 'Priya', kind: 'Requester' }]);
    const r = receive({ user: PM.slack, text: `remove <@${PRIYA}>` }, [
      { match: `/pulls?state=open&head=o:${PEOPLE_BRANCH}`, body: [{ number: 120, html_url: 'https://github.com/o/r/pull/120', head: { ref: PEOPLE_BRANCH } }] },
      { match: `/contents/${PEOPLE_PATH}?ref=`, body: file(branchText) },
    ]);
    expect(r.status, r.out).toBe(0);
    const w = writes(r.calls);
    expect(w.map(short)).toEqual([`PUT /contents/${PEOPLE_PATH}`, 'PATCH /pulls/120']);
    expect(JSON.parse(w[1].body)).toMatchObject({ state: 'closed' });
  });

  test("someone else's add does nothing; a name Slack won't give writes nothing and says why", () => {
    const other = receive({ user: 'U0STRANGER1', text: `add <@${PRIYA}>` }, []);
    expect(other.status, other.out).toBe(0);
    expect(other.calls).toEqual([]);
    const noName = receive({ user: PM.slack, text: `add <@${PRIYA}>` }, [
      { match: `/pulls?state=open&head=o:${PEOPLE_BRANCH}`, body: [] },
      { match: '/git/ref/heads/main', body: MAIN },
      { match: `/git/ref/heads/${PEOPLE_BRANCH}`, body: { message: 'Not Found' }, status: 404 },
      { match: `/contents/${PEOPLE_PATH}?ref=`, body: file(PEOPLE_TEXT) },
    ], { 'users.info': { ok: false, error: 'missing_scope' } });
    expect(noName.status, noName.out).toBe(0);
    expect(writes(noName.calls)).toEqual([]);
    expect(slackPosts(noName.calls).join('\n')).toContain('users:read');
  });

  test('a write GitHub refuses (a second change at the same moment) is told in the thread and fails the run', () => {
    const branchText = renderPeople(PEOPLE_TEXT, [...people, { slack: PRIYA, name: 'Priya', kind: 'Requester' }]);
    const r = receive({ user: PM.slack, text: `add <@${SAM}>` }, [
      { match: `/pulls?state=open&head=o:${PEOPLE_BRANCH}`, body: [{ number: 120, html_url: 'https://github.com/o/r/pull/120', head: { ref: PEOPLE_BRANCH } }] },
      { match: `/contents/${PEOPLE_PATH}?ref=`, body: file(branchText) },
      { match: `/contents/${PEOPLE_PATH}`, method: 'PUT', body: { message: 'is at x but expected blob1' }, status: 409 },
    ], { 'users.info': { ok: true, user: { id: SAM, real_name: 'Sam Jones' } } });
    expect(r.status).not.toBe(0);
    expect(writes(r.calls).map(short)).toEqual([`PUT /contents/${PEOPLE_PATH}`]);
    expect(slackPosts(r.calls).join('\n')).toContain("I couldn't make that change");
  });

  test('help for an add the bot can\'t read, with no GitHub call', () => {
    const r = receive({ user: PM.slack, text: 'add @Priya' }, []);
    expect(r.status, r.out).toBe(0);
    expect(r.calls.filter((c) => !c.url.includes('slack.com'))).toEqual([]);
    expect(slackPosts(r.calls)[0]).toContain('@mention');
  });
});

test.describe("the dispatcher's slack job (#971)", () => {
  test('its chesamel-bot token may open the people-list pull request', () => {
    const job = parse(readFileSync('.github/workflows/dispatcher.yml', 'utf8')).jobs.slack;
    const token = job.steps.find((s: { id?: string }) => s.id === 'token');
    expect(token.with['permission-pull-requests']).toBe('write');
    expect(token.with['permission-contents']).toBe('write');
    expect(job.steps.find((s: { uses?: string }) => s.uses?.startsWith('actions/checkout')).with['sparse-checkout']).toContain('.github/agents');
  });
});
