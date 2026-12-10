// #945 (follow-up from #924; the Project Manager's answer, Q9 on #18): a late
// change still waiting when the request's last Role ticket closes (the record
// closed with it, parent-close.ts) gets the 24-hour reminder and is dropped
// after 5 days, as on an open request; the whole-request check waits for it
// (coordinator-rules.ts coordinatorMode; slack-late-check.ts checkHeld for the
// watch and a refresh), and once it is dropped (or cancelled, #944) the check
// it held back runs without it: `request-done` is sent when it is owed
// (slack-late-check.ts checkOwed). The Decider gave both slack-due jobs' App
// token Contents write for that dispatch.

import { test, expect } from '@playwright/test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { parse } from 'yaml';
import { DROPPED_TEXT, HOUR_MS, LATE_CLOSED_WINDOW_MS, CLOSE_AFTER_MS, lateHoldsCheck, lateWaiting, waitReminder } from '../.github/agents/slack-remind.ts';
import { parseState, withState, type IntakeState, type SummaryItem } from '../.github/agents/slack-summary.ts';
import { parseChannels, parsePeople, requestBody } from '../.github/agents/slack-intake.ts';
import { MARK, coordinatorMode } from '../.github/agents/coordinator-rules.ts';
import { checkOwed } from '../.github/agents/slack-late-check.ts';
import { BOT, PARKED, SLACK_REQUEST, SLACK_REQUEST_AUTHOR } from '../.github/agents/engine.ts';

const ITEMS: SummaryItem[] = [{ page: 'Home page', change: 'The hero heading reads "Built for growth".', same: 'Everything below the hero.' }];
const MORE: SummaryItem[] = [...ITEMS, { page: 'Home page', change: 'The heading is green.', same: 'Its words.' }];
const prior = { n: 1, items: ITEMS, by: 'Alex' };
const late = (over: Partial<IntakeState> = {}): IntakeState => ({ stage: 'summary', n: 2, items: MORE, late: true, prior, ...over });

test.describe('a late change still waiting (#945)', () => {
  test('lateWaiting: a late change waiting in Slack, for its buttons, an answer or an Add something', () => {
    for (const stage of ['summary', 'question', 'change'] as const) expect(lateWaiting(late({ stage }))).toBe(true);
    // A Project Manager's round on GitHub is never timed, so nothing would ever drop it: it never holds the check.
    expect(lateWaiting(late({ stage: 'pm-question' }))).toBe(false);
    expect(lateWaiting(late({ stage: 'confirmed' }))).toBe(false);
    expect(lateWaiting({ stage: 'summary', n: 1, items: ITEMS })).toBe(false);
    expect(lateWaiting(late({ prior: undefined }))).toBe(false);
    expect(lateWaiting(null)).toBe(false);
    expect(lateHoldsCheck(withState('Words', late()))).toBe(true);
    expect(lateHoldsCheck(withState('Words', { stage: 'confirmed', n: 2, items: ITEMS }))).toBe(false);
  });

  test('the closed records slack-due reads reach back past a 5-day wait', () => {
    expect(LATE_CLOSED_WINDOW_MS).toBeGreaterThan(CLOSE_AFTER_MS);
  });

  const req = { author: SLACK_REQUEST_AUTHOR, labels: [SLACK_REQUEST], slackRequester: true };
  const done = [{ open: false }];

  test('the whole-request check waits for a late change waiting in Slack', () => {
    for (const stage of ['summary', 'question', 'change']) {
      expect(coordinatorMode({ ...req, open: false, slackStage: stage, slackLate: true, slackLateWaiting: true }, done)).toBeNull();
      // On an open request (reopened after its work was live) the intake still takes it on.
      expect(coordinatorMode({ ...req, open: true, slackStage: stage, slackLate: true, slackLateWaiting: true }, done)).toBe('intake');
    }
  });

  test('once the change is dropped (or with none, or on a Project Manager round), the check runs', () => {
    expect(coordinatorMode({ ...req, open: false, slackStage: 'confirmed', slackLate: false, slackLateWaiting: false }, done)).toBe('check');
    expect(coordinatorMode({ ...req, open: false, slackStage: 'pm-question', slackLate: true, slackLateWaiting: false }, done)).toBe('check');
    // Someone else's issue is unchanged.
    expect(coordinatorMode({ author: BOT, labels: [], open: false, slackStage: 'summary', slackLate: true, slackLateWaiting: true }, done)).toBe('check');
  });

  const closedAt = '2026-12-01T10:00:00Z';
  const ticket = (over = {}) => ({ number: 50, state: 'closed' as 'open' | 'closed', closed_at: closedAt as string | null, labels: [] as { name: string }[], ...over });
  const check = (at: string, mark: string = MARK.match, login = BOT) => ({ user: { login }, body: `${mark}\nThe check.`, created_at: at });

  test('checkOwed: every Role ticket done and no whole-request check since the last closed', () => {
    expect(checkOwed([ticket()], [])).toBe(true);
    expect(checkOwed([ticket()], [check('2026-11-30T10:00:00Z')])).toBe(true);
    for (const mark of [MARK.match, MARK.mismatch, MARK.mismatchCap]) expect(checkOwed([ticket()], [check('2026-12-01T11:00:00Z', mark)])).toBe(false);
    // Only chesamel-bot's answer counts.
    expect(checkOwed([ticket()], [check('2026-12-01T11:00:00Z', MARK.match, 'someone')])).toBe(true);
    // Still running, or nothing closed: no check yet.
    expect(checkOwed([ticket(), ticket({ number: 51, state: 'open', closed_at: null })], [])).toBe(false);
    expect(checkOwed([], [])).toBe(false);
    // A parked follow-up never holds it (#948).
    expect(checkOwed([ticket(), ticket({ number: 52, state: 'open', closed_at: null, labels: [{ name: PARKED }] })], [])).toBe(true);
  });
});

// ---------------------------------------------------------------- slack-due.ts, against a stand-in GitHub and Slack

type Route = { match: string; method?: string; body: unknown };

function runDue(routes: Route[]) {
  const dir = mkdtempSync(join(tmpdir(), 'late-closed-'));
  try {
    const log = join(dir, 'calls.jsonl');
    const stub = join(dir, 'stub.mjs');
    writeFileSync(
      stub,
      `import { appendFileSync } from 'node:fs';
const routes = ${JSON.stringify(routes)};
globalThis.fetch = async (url, init = {}) => {
  const method = init.method ?? 'GET';
  appendFileSync(${JSON.stringify(log)}, JSON.stringify({ method, url: String(url), body: init.body ? String(init.body) : '' }) + '\\n');
  if (String(url).startsWith('https://slack.com/')) return new Response(JSON.stringify({ ok: true, ts: '1.2' }), { status: 200, headers: { 'content-type': 'application/json' } });
  const path = String(url).replace('https://api.github.com/repos/o/r', '');
  const r = routes.find((r) => (r.method ?? 'GET') === method && (path === r.match || path.startsWith(r.match.includes('?') ? r.match : r.match + '?')));
  if (!r) return new Response(method === 'GET' ? '[]' : '{}', { status: method === 'GET' ? 200 : 201, headers: { 'content-type': 'application/json' } });
  return new Response(JSON.stringify(r.body), { status: 200, headers: { 'content-type': 'application/json' } });
};
`,
    );
    const res = spawnSync(process.execPath, ['--import', stub, resolve('.github/agents/slack-due.ts')], {
      env: { PATH: process.env.PATH, GITHUB_REPOSITORY: 'o/r', GITHUB_TOKEN: 'bot', SLACK_BOT_TOKEN: 'xoxb' },
      encoding: 'utf8',
    });
    let calls: { method: string; url: string; body: string }[] = [];
    try {
      calls = readFileSync(log, 'utf8')
        .trim()
        .split('\n')
        .filter(Boolean)
        .map((l) => JSON.parse(l));
    } catch {}
    return { status: res.status, out: `${res.stdout}${res.stderr}`, calls };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test.describe('slack-due.ts on a request closed with its last ticket while a late change waits (#945)', () => {
  const channels = parseChannels(readFileSync('.github/policy/channels.json', 'utf8'));
  const requester = parsePeople(readFileSync('.github/policy/people.json', 'utf8'))[0].slack;
  const record = {
    channel: channels[0].id,
    thread: '1765100000.000100',
    user: requester,
    name: 'Sam',
    files: [],
    first: { channel: channels[0].id, thread: '1765100000.000100' },
    words: 'Please change the heading.',
  };
  const ago = (hours: number) => new Date(Date.now() - hours * HOUR_MS).toISOString();
  const issue = (s: IntakeState, over: Record<string, unknown> = {}) => ({
    number: 40,
    title: 'Slack request',
    state: 'closed',
    state_reason: 'completed',
    user: { login: SLACK_REQUEST_AUTHOR },
    labels: [{ name: SLACK_REQUEST }],
    body: withState(requestBody(record, channels), s),
    ...over,
  });
  const closedTicket = { number: 50, title: 'Home page heading', state: 'closed', closed_at: ago(48), user: { login: BOT }, labels: [{ name: 'role:content-writer' }], body: 'x' };
  const checkComment = (hours: number) => ({ user: { login: BOT }, body: `${MARK.match}\nThe whole-request check matches.`, created_at: ago(hours) });
  const closedList = (...issues: unknown[]) => ({ match: `/issues?state=closed&labels=${SLACK_REQUEST}`, body: issues });
  const writes = (calls: { method: string; url: string; body: string }[]) => calls.filter((c) => c.method !== 'GET' && !c.url.startsWith('https://slack.com/'));
  const slackTexts = (calls: { url: string; body: string }[]) => calls.filter((c) => c.url.includes('chat.postMessage')).map((c) => JSON.parse(c.body).text as string);

  test('the closed records are read since a bounded time, never all of them', () => {
    const r = runDue([]);
    expect(r.status, r.out).toBe(0);
    const read = r.calls.find((c) => c.url.includes('state=closed'));
    expect(read?.url).toMatch(/[?&]since=\d{4}-\d\d-\d\dT/);
  });

  test('24 hours on: one reminder, as on an open request, and the record stays closed', () => {
    const s = late({ stage: 'question', n: 1, items: ITEMS, at: ago(25), rounds: 1 });
    const r = runDue([closedList(issue(s)), { match: '/issues/40/sub_issues', body: [closedTicket] }]);
    expect(r.status, r.out).toBe(0);
    const patch = writes(r.calls).find((c) => c.method === 'PATCH' && c.url.endsWith('/issues/40'))!;
    expect(parseState(JSON.parse(patch.body).body)?.reminded).toBeTruthy();
    expect(JSON.parse(patch.body).state).toBeUndefined();
    expect(slackTexts(r.calls)).toEqual([waitReminder('question', true)]);
    expect(r.calls.some((c) => c.url.endsWith('/dispatches'))).toBe(false);
  });

  test('5 days on: only the change is dropped, and the whole-request check is started', () => {
    const s = late({ at: ago(121), reminded: ago(96) });
    const r = runDue([closedList(issue(s)), { match: '/issues/40/sub_issues', body: [closedTicket] }]);
    expect(r.status, r.out).toBe(0);
    const w = writes(r.calls);
    const patch = w.find((c) => c.method === 'PATCH' && c.url.endsWith('/issues/40'))!;
    const kept = parseState(JSON.parse(patch.body).body)!;
    expect(kept).toMatchObject({ stage: 'confirmed', confirmedN: 1, items: ITEMS });
    expect(kept.late).toBeUndefined();
    expect(slackTexts(r.calls)).toEqual([DROPPED_TEXT]);
    // Already closed: no second close.
    expect(w.filter((c) => c.method === 'PATCH' && JSON.parse(c.body).state)).toEqual([]);
    const sent = w.filter((c) => c.url.endsWith('/dispatches'));
    expect(sent).toHaveLength(1);
    expect(JSON.parse(sent[0].body).client_payload).toMatchObject({ kind: 'request-done', ticket: 40, actor: BOT });
    // The dispatch comes after the record says the change is dropped.
    expect(w.indexOf(sent[0])).toBeGreaterThan(w.indexOf(patch));
  });

  test('a check already answered since the last ticket closed: no second check', () => {
    const s = late({ at: ago(121), reminded: ago(96) });
    const r = runDue([closedList(issue(s)), { match: '/issues/40/sub_issues', body: [closedTicket] }, { match: '/issues/40/comments', body: [checkComment(47)] }]);
    expect(r.status, r.out).toBe(0);
    expect(r.calls.some((c) => c.url.endsWith('/dispatches'))).toBe(false);
  });

  test('a request reopened for its late change after its work was live (its check done) closes again, with no second check', () => {
    const s = late({ at: ago(121), reminded: ago(96) });
    const open = issue(s, { state: 'open', state_reason: null });
    const r = runDue([
      { match: `/issues?state=open&labels=${SLACK_REQUEST}`, body: [open] },
      { match: '/issues/40/sub_issues', body: [closedTicket] },
      { match: '/issues/40/comments', body: [checkComment(47)] },
    ]);
    expect(r.status, r.out).toBe(0);
    const w = writes(r.calls);
    expect(w.some((c) => c.method === 'PATCH' && JSON.parse(c.body).state === 'closed')).toBe(true);
    expect(w.some((c) => c.url.endsWith('/dispatches'))).toBe(false);
  });

  test('a request reopened while the check it held back still waits: closed again, and the check starts', () => {
    const s = late({ at: ago(121), reminded: ago(96) });
    const open = issue(s, { state: 'open', state_reason: null });
    const r = runDue([{ match: `/issues?state=open&labels=${SLACK_REQUEST}`, body: [open] }, { match: '/issues/40/sub_issues', body: [closedTicket] }]);
    expect(r.status, r.out).toBe(0);
    const w = writes(r.calls);
    const close = w.findIndex((c) => c.method === 'PATCH' && JSON.parse(c.body).state === 'closed');
    const sent = w.findIndex((c) => c.url.endsWith('/dispatches'));
    expect(close).toBeGreaterThanOrEqual(0);
    expect(sent).toBeGreaterThan(close);
    expect(JSON.parse(w[sent].body).client_payload).toMatchObject({ kind: 'request-done', ticket: 40 });
  });

  test('a closed record with nothing late waiting, or closed as not planned, is left alone', () => {
    const r = runDue([
      closedList(
        issue({ stage: 'confirmed', n: 1, items: ITEMS }, { number: 41 }),
        issue(late({ at: ago(121), reminded: ago(96) }), { number: 42, state_reason: 'not_planned' }),
        issue({ stage: 'summary', n: 1, items: ITEMS, at: ago(200) }, { number: 43 }),
      ),
    ]);
    expect(r.status, r.out).toBe(0);
    expect(writes(r.calls)).toEqual([]);
    expect(slackTexts(r.calls)).toEqual([]);
  });
});

test('both slack-due jobs may send request-done (Contents write), with no cron', () => {
  const dispatcher = parse(readFileSync('.github/workflows/dispatcher.yml', 'utf8'));
  const coordinator = parse(readFileSync('.github/workflows/role-coordinator.yml', 'utf8'));
  for (const job of [dispatcher.jobs['slack-due'], coordinator.jobs['slack-due']]) {
    const token = job.steps.find((s: { id?: string }) => s.id === 'token');
    expect(token.with['permission-contents']).toBe('write');
    expect(token.with['permission-issues']).toBe('write');
  }
  expect(dispatcher.on.schedule).toBeUndefined();
  expect(coordinator.on.schedule).toBeUndefined();
});
