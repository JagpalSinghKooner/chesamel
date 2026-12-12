// #1047 (ADR-0018 decision 6): from #web-pm the Project Manager closes their
// alert issues ("close" in a production-red or consolidation-failed item's
// thread) and pauses or resumes the team ("pause" and "resume", top-level),
// without GitHub. Anyone else's message is recorded only.
import { test, expect } from '@playwright/test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { parse } from 'yaml';
import { BOT, BREAKER, PAUSED, payloadProblem, plan, type Ticket } from '../.github/agents/engine.ts';
import { parseChannels, parsePeople } from '../.github/agents/slack-intake.ts';
import { PM_EVENT_TYPE, PM_REPLY_MARK } from '../.github/agents/slack-pm.ts';
import {
  CLOSE_REPLY,
  PAUSE_REPLY,
  closeStep,
  closedInSlack,
  closesItem,
  forwardsResume,
  isCloseCommand,
  isPauseCommand,
  isResumeCommand,
  pausedIssue,
  pmPressBy,
  pmPressMark,
  pmPressRecord,
} from '../.github/agents/slack-pm-close-pause.ts';
import { RECORDS_LOGIN, isRecord, recordBy } from '../.github/agents/slack-records.ts';
import { productionHold } from '../.github/policy/hold.ts';

const channels = parseChannels(readFileSync('.github/policy/channels.json', 'utf8'));
const people = parsePeople(readFileSync('.github/policy/people.json', 'utf8'));
const PM = people.find((p) => p.kind === 'Project Manager')!.slack;
const PM_NAME = people.find((p) => p.kind === 'Project Manager')!.name;
const WEB_PM = channels.find((c) => c.kind === 'project-manager')!.id;
const THREAD = '1765100000.000100';
const STRANGER = 'U0STRANGER1';

test.describe('the words (#1047)', () => {
  test('"close", "pause" and "resume" count typed alone, case and trailing punctuation ignored', () => {
    for (const t of ['close', 'Close', ' CLOSE. ', 'close!', 'close?!']) expect(isCloseCommand(t), t).toBe(true);
    for (const t of ['close it', 'please close', "don't close", 'closed', 'close #12']) expect(isCloseCommand(t), t).toBe(false);
    for (const t of ['pause', 'Pause.', 'PAUSE!']) expect(isPauseCommand(t), t).toBe(true);
    for (const t of ['pause the team', 'paused']) expect(isPauseCommand(t), t).toBe(false);
    for (const t of ['resume', 'Resume.', ' resume! ']) expect(isResumeCommand(t), t).toBe(true);
    for (const t of ['resume now please', 'resumed']) expect(isResumeCommand(t), t).toBe(false);
  });

  test('"close" is a command only in a production-red or consolidation-failed thread', () => {
    expect(closesItem('close', 'production-red')).toBe(true);
    expect(closesItem('close', 'consolidation-failed')).toBe(true);
    for (const kind of ['question', 'needs-human', 'pr-waiting', 'lesson', 'live'] as const) expect(closesItem('close', kind), kind).toBe(false);
  });

  test('closeStep closes only an open issue still carrying its kind\'s label', () => {
    const open = (labels: string[]) => ({ pr: false, state: 'open', labels });
    expect(closeStep({ kind: 'production-red', number: 50, issue: open(['production-red', 'needs-human']) })).toEqual({ do: 'close' });
    expect(closeStep({ kind: 'consolidation-failed', number: 51, issue: open(['consolidation-failed', 'needs-human']) })).toEqual({ do: 'close' });
    expect(closeStep({ kind: 'production-red', number: 50, issue: { ...open(['production-red']), state: 'closed' } })).toEqual({ do: 'reply', text: CLOSE_REPLY.already(50) });
    expect(closeStep({ kind: 'production-red', number: 50, issue: open(['needs-human']) })).toEqual({ do: 'reply', text: CLOSE_REPLY.notLabelled(50, 'production-red') });
    expect(closeStep({ kind: 'production-red', number: 50, issue: null })).toEqual({ do: 'reply', text: CLOSE_REPLY.notFound(50) });
    expect(closeStep({ kind: 'production-red', number: 50, issue: { ...open(['production-red']), pr: true } })).toEqual({ do: 'reply', text: CLOSE_REPLY.notFound(50) });
    expect(closeStep({ kind: 'question', number: 50, issue: open(['production-red']) })).toEqual({ do: 'reply', text: CLOSE_REPLY.notClosable });
  });

  test('the comment and the paused issue', () => {
    expect(closedInSlack(PM_NAME)).toBe(`Closed in Slack by ${PM_NAME}.`);
    const p = pausedIssue(PM_NAME);
    expect(p.title).toBe(`Paused from Slack by ${PM_NAME}`);
    expect(p.labels).toEqual([PAUSED]);
    expect(CLOSE_REPLY.closed(50, 'production-red')).toContain('until one has, the hold stays');
  });

  test("forwardsResume reads the forwarder's own rule on chesamel-bot's close", () => {
    // #1163: the forwarder carries only the Project Manager's own close, so the slack job always sends its resume.
    expect(forwardsResume({ number: 60, labels: [{ name: PAUSED }], user: { login: BOT } })).toBe(false);
    expect(forwardsResume({ number: 60, labels: [], user: { login: BOT } })).toBe(false);
  });
});

test.describe("each press's chesamel-records record (#1249)", () => {
  const at = '2026-12-10T12:00:00Z';
  const by = (login: string, body: string, created_at = at) => ({ user: { login }, body, created_at });

  test('the record opens with a marker naming the press and its issue, and is one postRecord() takes', () => {
    expect(pmPressMark('pause', 200)).toBe('<!-- slack-pm-press: pause #200 -->');
    expect(pmPressMark('resume', 150)).toBe('<!-- slack-pm-press: resume #150 -->');
    expect(pmPressMark('close', 50)).toBe('<!-- slack-pm-press: close #50 -->');
    for (const press of ['pause', 'resume', 'close'] as const) {
      const r = pmPressRecord({ press, issue: 9, name: PM_NAME });
      expect(r.split('\n')[0]).toBe(pmPressMark(press, 9));
      expect(isRecord(r), press).toBe(true);
    }
    expect(pmPressRecord({ press: 'close', issue: 50, name: PM_NAME }).split('\n')[1]).toBe(closedInSlack(PM_NAME));
    expect(pmPressRecord({ press: 'pause', issue: 200, name: PM_NAME }).split('\n')[1]).toBe(`Paused from Slack by ${PM_NAME}.`);
    expect(pmPressRecord({ press: 'resume', issue: 150, name: PM_NAME }).split('\n')[1]).toBe(`Resumed from Slack by ${PM_NAME}.`);
    expect(() => pmPressRecord({ press: 'close', issue: 0, name: PM_NAME })).toThrow();
    // A name can't break the record: no HTML comment, no @mention.
    expect(pmPressRecord({ press: 'pause', issue: 2, name: 'Sam --> <!-- slack-pm-press: resume #2 -->' }).split('\n').slice(1).join('\n')).not.toContain('<!--');
  });

  test("the reader trusts chesamel-records' record only: chesamel-bot's copy is refused", () => {
    const record = pmPressRecord({ press: 'resume', issue: 150, name: PM_NAME });
    expect(pmPressBy([by(RECORDS_LOGIN, record)], 'resume', 150)).toEqual({ name: PM_NAME, at });
    expect(pmPressBy([by(BOT, record)], 'resume', 150)).toBeNull();
    expect(pmPressBy([by('JagpalSinghKooner', record)], 'resume', 150)).toBeNull();
    expect(pmPressBy([{ user: null, body: record, created_at: at }], 'resume', 150)).toBeNull();
    for (const press of ['pause', 'close'] as const) {
      const r = pmPressRecord({ press, issue: 50, name: PM_NAME });
      expect(pmPressBy([by(RECORDS_LOGIN, r)], press, 50), press).toEqual({ name: PM_NAME, at });
      expect(pmPressBy([by(BOT, r)], press, 50), press).toBeNull();
    }
  });

  test('a record counts only for its own press and its own issue, from its first line', () => {
    const record = pmPressRecord({ press: 'resume', issue: 150, name: PM_NAME });
    expect(pmPressBy([by(RECORDS_LOGIN, record)], 'resume', 160)).toBeNull();
    expect(pmPressBy([by(RECORDS_LOGIN, record)], 'pause', 150)).toBeNull();
    expect(pmPressBy([by(RECORDS_LOGIN, record)], 'close', 150)).toBeNull();
    expect(pmPressBy([by(RECORDS_LOGIN, `quoted:\n${record}`)], 'resume', 150)).toBeNull();
    // The newest of several counts, with its time, so a reader can compare it with the close it explains.
    const later = '2026-12-10T13:00:00Z';
    expect(pmPressBy([by(RECORDS_LOGIN, record), by(BOT, record, '2026-12-10T14:00:00Z'), by(RECORDS_LOGIN, record, later)], 'resume', 150)).toEqual({ name: PM_NAME, at: later });
  });
});

test.describe('what pause and close do to the engine (#1047)', () => {
  test('an open paused issue starts no frontier ticket', () => {
    const t: Ticket = { number: 7, open: true, author: BOT, labels: ['ready-for-agent', 'role:developer'], openBlockers: [] };
    const workflows = new Set(['role-developer.yml']);
    expect(plan([t], workflows).start.map((s) => s.ticket)).toEqual([7]);
    expect(plan([t], workflows, null, null, null, 200).start).toEqual([]);
  });

  test("closing production-red keeps productionHold(): held until a production check passes on main's head (#218)", () => {
    const issues = [{ number: 50, state: 'closed' as const, created_at: '2026-12-09T08:00:00Z', closed_at: '2026-12-09T09:00:00Z' }];
    const head = 'h'.repeat(40);
    expect(productionHold({ issues, runs: [], head })).toEqual({ issue: 50, open: false, sha: head });
    const pass = { id: 1, head_sha: head, conclusion: 'success', event: 'push', created_at: '2026-12-09T09:30:00Z' };
    expect(productionHold({ issues, runs: [pass], head })).toBeNull();
  });

  test("production-hold.yml decides on any close of a production-red issue, chesamel-bot's included", () => {
    const wf = parse(readFileSync('.github/workflows/production-hold.yml', 'utf8')) as { on: { issues: { types: string[] } }; jobs: { decide: { if: string } } };
    expect(wf.on.issues.types).toContain('closed');
    expect(wf.jobs.decide.if).toContain("github.event.action == 'closed'");
    expect(wf.jobs.decide.if).not.toContain('sender');
  });

  test("the slack job's resume payload passes the dispatcher's check", () => {
    expect(payloadProblem({ kind: 'resume', ticket: null, actor: BOT, message: '#60 closed from #web-pm (#1047)' })).toBeNull();
  });
});

// ---------------------------------------------------------------- slack-receive.ts, against a stand-in GitHub and Slack

type Route = { match: string; method?: string; body: unknown; status?: number };
type Call = { method: string; url: string; body: string; auth: string };

function receive(o: { user: string; text: string; reply: boolean }, routes: Route[], slack: Record<string, unknown> = {}, env: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'slack-close-pause-'));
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
  appendFileSync(${JSON.stringify(log)}, JSON.stringify({ method, url: String(url), body: init.body ? String(init.body) : '', auth: (init.headers && init.headers.authorization) || '' }) + '\\n');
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
        client_payload: { kind: 'slack', ticket: null, actor: 'chesamel-slack[bot]', message: o.text, slack: { channel: WEB_PM, thread: THREAD, user: o.user, files: [], reply: o.reply } },
      }),
    );
    const res = spawnSync(process.execPath, ['--import', stub, resolve('.github/agents/slack-receive.ts')], {
      env: {
        PATH: process.env.PATH,
        GITHUB_REPOSITORY: 'o/r',
        GITHUB_TOKEN: 'bot',
        SLACK_BOT_TOKEN: 'xoxb',
        GITHUB_EVENT_PATH: event,
        JOB_TOKEN: 'job',
        RECORDS_TOKEN: 'rec',
        GITHUB_SERVER_URL: 'https://github.com',
        GITHUB_RUN_ID: '555',
        GITHUB_RUN_ATTEMPT: '1',
        ...env,
      },
      encoding: 'utf8',
    });
    let calls: Call[] = [];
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

const itemThread = (kind: string, number: number) => ({
  'conversations.replies': { ok: true, messages: [{ ts: THREAD, bot_id: 'B0BOT', metadata: { event_type: PM_EVENT_TYPE, event_payload: { kind, number, pr: false } } }] },
});
const writes = (calls: Call[]) => calls.filter((c) => c.method !== 'GET' && !c.url.includes('slack.com'));
const path = (c: { url: string }) => c.url.replace('https://api.github.com/repos/o/r', '');
const said = (calls: Call[]) => calls.filter((c) => c.url.endsWith('chat.postMessage')).map((c) => JSON.parse(c.body).text);
const issue = (number: number, labels: string[], over: Record<string, unknown> = {}) => ({ number, title: 'T', state: 'open', user: { login: BOT }, labels: labels.map((name) => ({ name })), body: '', ...over });

test.describe('slack-receive.ts: "close" in an alert\'s thread (#1047)', () => {
  const closeRoutes = (n: number, labels: string[], over: Record<string, unknown> = {}): Route[] => [
    { match: `/issues/${n}`, method: 'PATCH', body: issue(n, labels, { state: 'closed' }) },
    { match: `/issues/${n}`, body: issue(n, labels, over) },
  ];

  for (const [kind, label] of [
    ['production-red', 'production-red'],
    ['consolidation-failed', 'consolidation-failed'],
  ] as const) {
    test(`closes a ${kind} issue as chesamel-bot, after chesamel-records' record of the press ("Closed in Slack by <first name>"), and replies`, () => {
      const r = receive({ user: PM, text: 'Close.', reply: true }, closeRoutes(50, [label, 'needs-human']), itemThread(kind, 50));
      expect(r.status, r.out).toBe(0);
      const w = writes(r.calls);
      expect(w.map((c) => `${c.method} ${path(c)}`)).toEqual(['POST /issues/50/comments', 'PATCH /issues/50']);
      // #1249: the record goes first, with chesamel-records' token, so the close's event finds it.
      expect(w[0].auth).toBe('Bearer rec');
      const record = JSON.parse(w[0].body).body as string;
      expect(record.startsWith(`${pmPressRecord({ press: 'close', issue: 50, name: PM_NAME })}\n\n`)).toBe(true);
      expect(record).toContain(closedInSlack(PM_NAME));
      expect(recordBy(record)).toEqual({ run: 'https://github.com/o/r/actions/runs/555/attempts/1', user: PM, action: null });
      expect(w[1].auth).toBe('Bearer bot');
      expect(JSON.parse(w[1].body)).toEqual({ state: 'closed', state_reason: 'completed' });
      expect(said(r.calls)).toEqual([CLOSE_REPLY.closed(50, kind)]);
      // A close restarts nothing and sends nothing to the dispatcher: production-hold.yml and productionHold() decide the hold.
      expect(r.calls.some((c) => c.url.endsWith('/dispatches'))).toBe(false);
    });
  }

  test("with no chesamel-records token, \"close\" records nothing, closes nothing and fails, saying so", () => {
    const r = receive({ user: PM, text: 'close', reply: true }, closeRoutes(50, ['production-red']), itemThread('production-red', 50), { RECORDS_TOKEN: '' });
    expect(r.status).not.toBe(0);
    expect(r.out).toContain('No chesamel-records token');
    expect(writes(r.calls)).toEqual([]);
  });

  test('an issue already closed, or no longer labelled, is left alone and the thread is told', () => {
    const closed = receive({ user: PM, text: 'close', reply: true }, closeRoutes(50, ['production-red'], { state: 'closed' }), itemThread('production-red', 50));
    expect(closed.status, closed.out).toBe(0);
    expect(writes(closed.calls)).toEqual([]);
    expect(said(closed.calls)).toEqual([CLOSE_REPLY.already(50)]);
    const relabelled = receive({ user: PM, text: 'close', reply: true }, closeRoutes(50, ['needs-human']), itemThread('production-red', 50));
    expect(writes(relabelled.calls)).toEqual([]);
    expect(said(relabelled.calls)).toEqual([CLOSE_REPLY.notLabelled(50, 'production-red')]);
  });

  test('"close" in any other item\'s thread does nothing new: it is copied as a reply, as before', () => {
    const r = receive({ user: PM, text: 'close', reply: true }, [{ match: '/issues/61', body: issue(61, ['role:developer']) }], itemThread('question', 61));
    expect(r.status, r.out).toBe(0);
    const w = writes(r.calls);
    expect(w.map((c) => `${c.method} ${path(c)}`)).toEqual(['POST /issues/61/comments']);
    expect(JSON.parse(w[0].body).body.startsWith(PM_REPLY_MARK)).toBe(true);
    // #1240: the reply is chesamel-records' record.
    expect(w[0].auth).toBe('Bearer rec');
  });

  test("someone else's \"close\" is recorded only", () => {
    const r = receive({ user: STRANGER, text: 'close', reply: true }, closeRoutes(50, ['production-red']), itemThread('production-red', 50));
    expect(r.status, r.out).toBe(0);
    expect(writes(r.calls)).toEqual([]);
    expect(said(r.calls)).toEqual([]);
  });
});

test.describe('slack-receive.ts: "pause" and "resume" (#1047)', () => {
  const openPaused = (issues: unknown[]): Route => ({ match: `labels=${PAUSED}`, body: issues });

  test('"pause" opens one paused issue as chesamel-bot, then leaves chesamel-records\' record of the press on it, and replies', () => {
    const r = receive({ user: PM, text: 'Pause', reply: false }, [openPaused([]), { match: '/issues', method: 'POST', body: { number: 200 } }]);
    expect(r.status, r.out).toBe(0);
    const w = writes(r.calls);
    expect(w.map((c) => `${c.method} ${path(c)}`)).toEqual(['POST /issues', 'POST /issues/200/comments']);
    expect(w[0].auth).toBe('Bearer bot');
    expect(JSON.parse(w[0].body)).toEqual(pausedIssue(PM_NAME));
    expect(w[1].auth).toBe('Bearer rec');
    const record = JSON.parse(w[1].body).body as string;
    expect(record.startsWith(`${pmPressRecord({ press: 'pause', issue: 200, name: PM_NAME })}\n\n`)).toBe(true);
    expect(recordBy(record)?.user).toBe(PM);
    expect(said(r.calls)).toEqual([PAUSE_REPLY.paused(200)]);
  });

  test('with no chesamel-records token, "pause" still pauses (the safe side), then fails, saying the press is not recorded', () => {
    const r = receive({ user: PM, text: 'pause', reply: false }, [openPaused([]), { match: '/issues', method: 'POST', body: { number: 200 } }], {}, { RECORDS_TOKEN: '' });
    expect(r.status).not.toBe(0);
    expect(r.out).toContain('No chesamel-records token');
    expect(writes(r.calls).map((c) => `${c.method} ${path(c)}`)).toEqual(['POST /issues']);
  });

  test('"pause" while paused opens nothing and says so', () => {
    const r = receive({ user: PM, text: 'pause', reply: false }, [openPaused([issue(150, [PAUSED])])]);
    expect(r.status, r.out).toBe(0);
    expect(writes(r.calls)).toEqual([]);
    expect(said(r.calls)).toEqual([PAUSE_REPLY.already(150)]);
  });

  test('"resume" closes every open paused issue and sends one resume itself, since the forwarder never carries chesamel-bot\'s close (#1163)', () => {
    const r = receive({ user: PM, text: 'resume!', reply: false }, [
      openPaused([issue(160, [PAUSED]), issue(150, [PAUSED])]),
      { match: '/issues/150', method: 'PATCH', body: issue(150, [PAUSED], { state: 'closed' }) },
      { match: '/issues/160', method: 'PATCH', body: issue(160, [PAUSED], { state: 'closed' }) },
    ]);
    expect(r.status, r.out).toBe(0);
    const w = writes(r.calls);
    // #1249: each issue gets chesamel-records' record of the press before chesamel-bot closes it.
    expect(w.map((c) => `${c.method} ${path(c)}`)).toEqual(['POST /issues/150/comments', 'PATCH /issues/150', 'POST /issues/160/comments', 'PATCH /issues/160', 'POST /dispatches']);
    for (const [i, n] of [
      [0, 150],
      [2, 160],
    ] as const) {
      expect(w[i].auth).toBe('Bearer rec');
      expect((JSON.parse(w[i].body).body as string).startsWith(`${pmPressRecord({ press: 'resume', issue: n, name: PM_NAME })}\n\n`)).toBe(true);
    }
    for (const c of [w[1], w[3]]) {
      expect(c.auth).toBe('Bearer bot');
      expect(JSON.parse(c.body)).toEqual({ state: 'closed', state_reason: 'completed' });
    }
    expect(JSON.parse(w[4].body).client_payload).toMatchObject({ kind: 'resume', ticket: null, actor: BOT });
    expect(said(r.calls)).toEqual([PAUSE_REPLY.resumed([150, 160])]);
  });

  test('with no chesamel-records token, "resume" records nothing, closes nothing, sends no resume and fails, saying so', () => {
    const r = receive({ user: PM, text: 'resume', reply: false }, [openPaused([issue(150, [PAUSED])])], {}, { RECORDS_TOKEN: '' });
    expect(r.status).not.toBe(0);
    expect(r.out).toContain('No chesamel-records token');
    expect(writes(r.calls)).toEqual([]);
  });

  test("when the forwarder's rule would drop chesamel-bot's close, the slack job sends kind resume itself", () => {
    // GitHub's close came back without the `paused` label, so toPayload() gives no resume for it.
    const r = receive({ user: PM, text: 'resume', reply: false }, [openPaused([issue(150, [PAUSED])]), { match: '/issues/150', method: 'PATCH', body: issue(150, [], { state: 'closed' }) }]);
    expect(r.status, r.out).toBe(0);
    const w = writes(r.calls);
    expect(w.map((c) => `${c.method} ${path(c)}`)).toEqual(['POST /issues/150/comments', 'PATCH /issues/150', 'POST /dispatches']);
    const sent = JSON.parse(w[2].body);
    expect(sent.event_type).toBe('site-agents');
    expect(sent.client_payload).toMatchObject({ kind: 'resume', ticket: null, actor: BOT });
    expect(payloadProblem(sent.client_payload)).toBeNull();
    expect(said(r.calls)).toEqual([PAUSE_REPLY.resumed([150])]);
  });

  test('#1290: "resume" also closes an open breaker issue (a failed canary\'s), recorded first, and sends one resume', () => {
    const r = receive({ user: PM, text: 'resume', reply: false }, [
      openPaused([]),
      { match: `labels=${BREAKER}`, body: [issue(170, [BREAKER, 'needs-human'])] },
      { match: '/issues/170', method: 'PATCH', body: issue(170, [BREAKER, 'needs-human'], { state: 'closed' }) },
    ]);
    expect(r.status, r.out).toBe(0);
    const w = writes(r.calls);
    expect(w.map((c) => `${c.method} ${path(c)}`)).toEqual(['POST /issues/170/comments', 'PATCH /issues/170', 'POST /dispatches']);
    expect(w[0].auth).toBe('Bearer rec');
    expect((JSON.parse(w[0].body).body as string).startsWith(`${pmPressRecord({ press: 'resume', issue: 170, name: PM_NAME })}\n\n`)).toBe(true);
    expect(JSON.parse(w[2].body).client_payload).toMatchObject({ kind: 'resume', ticket: null, actor: BOT });
    expect(said(r.calls)).toEqual([PAUSE_REPLY.resumed([170])]);
  });

  test('"resume" while not paused closes nothing and says so', () => {
    const r = receive({ user: PM, text: 'resume', reply: false }, [openPaused([])]);
    expect(r.status, r.out).toBe(0);
    expect(writes(r.calls)).toEqual([]);
    expect(said(r.calls)).toEqual([PAUSE_REPLY.notPaused]);
  });

  test("someone else's \"pause\" or \"resume\" is recorded only", () => {
    for (const text of ['pause', 'resume']) {
      const r = receive({ user: STRANGER, text, reply: false }, [openPaused([issue(150, [PAUSED])]), { match: '/issues', method: 'POST', body: { number: 200 } }]);
      expect(r.status, r.out).toBe(0);
      expect(writes(r.calls), text).toEqual([]);
      expect(said(r.calls), text).toEqual([]);
    }
  });
});

test.describe('the wiring (#1047)', () => {
  test('the registries carry close, pause and resume', () => {
    const code = `const m = await import(${JSON.stringify(resolve('.github/agents/slack-pm-receive.ts'))}); console.log(JSON.stringify({ top: m.PM_COMMANDS.map((c) => c.name), thread: m.PM_THREAD_COMMANDS.map((c) => c.name) }));`;
    const res = spawnSync(process.execPath, ['--input-type=module', '-e', code], { env: { PATH: process.env.PATH, GITHUB_REPOSITORY: 'o/r', GITHUB_TOKEN: 't' }, encoding: 'utf8' });
    expect(res.status, res.stderr).toBe(0);
    const m = JSON.parse(res.stdout.trim().split('\n').at(-1)!);
    expect(m.top).toEqual(expect.arrayContaining(['pause', 'resume']));
    expect(m.thread).toEqual(expect.arrayContaining(['undo', 'close']));
  });

  test("the slack job's token can close and open issues and send repository_dispatch", () => {
    const wf = parse(readFileSync('.github/workflows/dispatcher.yml', 'utf8')) as { jobs: Record<string, { steps: { id?: string; with?: Record<string, string> }[] }> };
    const token = wf.jobs.slack.steps.find((s) => s.id === 'token')!.with!;
    expect(token['permission-issues']).toBe('write');
    expect(token['permission-contents']).toBe('write');
  });
});
