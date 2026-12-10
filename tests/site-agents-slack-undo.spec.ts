// #970 (ADR-0016 decisions 33 and 34, Q14, Q17, Pre-settled on #970): Undo
// one live change from #web-pm. Each live Slack change's "It's live" item in
// #web-pm carries Undo (or a typed "undo" in its thread); the original
// ticket's Role builds a `git revert` of its merge as a new pull request; a
// conflict goes to needs-human; the Project Manager approves it with their
// Approve press (the #951 record), which counts for their list too (#1046);
// once it is live, the item's thread is told "Undone, now live".
import { test, expect } from '@playwright/test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { parse } from 'yaml';
import { BOT, PROJECT_MANAGER } from '../.github/agents/engine.ts';
import { parseChannels, parsePeople, requestBody } from '../.github/agents/slack-intake.ts';
import { PM_ACTION, PM_EVENT_TYPE, approveValue, pmItemMessage, pmItemOf } from '../.github/agents/slack-pm.ts';
import { isUndoCommand, liveItem, undoTicket, UNDO_TICKET_MARK, UNDONE_MARK, UNDO_REPLY } from '../.github/agents/slack-undo.ts';
import { trustedUndoOf, undoMark, undoOf } from '../.github/policy/slack-undo.ts';
import { trustedUndoOf as agentsTrustedUndoOf } from '../.github/agents/slack-undo-mark.ts';
import { NO_RECORDS_TOKEN, openUndoTicket, postRecord, recordBy } from '../.github/agents/slack-records.ts';
import { isTrustedTicket, notFrontier } from '../.github/agents/engine.ts';
import { undoTicketOf, undoTicketRecord } from '../.github/agents/slack-undo.ts';
import { namesFile } from '../.github/agents/stale-rules.ts';
import { pmApprovedBy, webPmApprovalRecord } from '../.github/policy/slack-approved.ts';
import { APPROVAL_ONLY_MARKER, evaluate, report, type PolicyInput } from '../.github/policy/policy.ts';

const SHA = 'a'.repeat(40);
const MERGED = 'c'.repeat(40);
const REPO = 'JagpalSinghKooner/chesamel';
const channels = parseChannels(readFileSync('.github/policy/channels.json', 'utf8'));
const people = parsePeople(readFileSync('.github/policy/people.json', 'utf8'));
const PM = people.find((p) => p.kind === 'Project Manager')!.slack;
const PM_NAME = people.find((p) => p.kind === 'Project Manager')!.name;
const WEB_PM = channels.find((c) => c.kind === 'project-manager')!.id;
const THREAD = '1765100000.000100';
const REQ = channels.find((c) => c.kind === 'request')!.id;
const bot = (body: string) => ({ user: { login: BOT }, body });
// #1131: the Project Manager's Approve is chesamel-records' record.
const RECORDS = 'chesamel-records[bot]';
const rec = (body: string) => ({ user: { login: RECORDS }, body });

const base = (over: Partial<PolicyInput> = {}): PolicyInput => ({
  author: BOT,
  headSha: SHA,
  body: 'Ticket: #130',
  commitMessages: ['Revert "Footer (#77)"'],
  files: [{ filename: 'src/content/pages/about.md', status: 'modified' }],
  reviews: [],
  isChangeRequest: false,
  ...over,
});

test.describe("the undo ticket's marker (#970)", () => {
  test('it is read from the first line only, and round-trips', () => {
    const mark = undoMark({ pr: 77, sha: MERGED, thread: THREAD });
    expect(undoOf(`${mark}\n## Parent`)).toEqual({ pr: 77, sha: MERGED, thread: THREAD });
    expect(undoOf(`Some words\n${mark}`)).toBeNull();
    expect(undoOf(null)).toBeNull();
    expect(undoOf('<!-- slack-undo: pr=0 sha=abc thread=x -->')).toBeNull();
    expect(() => undoMark({ pr: 77, sha: 'abc', thread: THREAD })).toThrow();
  });
});

test.describe('#1248: the undo ticket and its note are chesamel-records\'', () => {
  const body = `${undoMark({ pr: 77, sha: MERGED, thread: THREAD })}\n## Parent`;
  const note = undoTicketRecord({ ticket: 130, by: PM_NAME });
  const RUN = 'https://github.com/o/r/actions/runs/1/attempts/1';
  const PRESS = { user: PM, action: PM_ACTION.undo };

  test('an undo ticket counts only when chesamel-records opened it', () => {
    expect(trustedUndoOf({ author: RECORDS, body })).toEqual({ pr: 77, sha: MERGED, thread: THREAD });
    for (const author of [BOT, PROJECT_MANAGER, 'someone', '', null]) expect(trustedUndoOf({ author, body }), String(author)).toBeNull();
    expect(trustedUndoOf({ author: RECORDS, body: 'No marker' })).toBeNull();
    expect(trustedUndoOf(null)).toBeNull();
  });

  test("the agents folder's copy of the marker is byte-for-byte the Policy check's, and no agents file reaches into .github/policy for it", () => {
    // Many jobs check out .github/agents alone, and engine.ts loads the copy (#981).
    expect(readFileSync('.github/agents/slack-undo-mark.ts', 'utf8')).toBe(readFileSync('.github/policy/slack-undo.ts', 'utf8'));
    expect(agentsTrustedUndoOf({ author: RECORDS, body })).toEqual(trustedUndoOf({ author: RECORDS, body }));
    for (const f of ['engine.ts', 'slack-records.ts', 'slack-undo.ts', 'slack-undo-run.ts']) {
      expect(readFileSync(`.github/agents/${f}`, 'utf8'), f).not.toContain('../policy/slack-undo.ts');
    }
  });

  test('its note counts only from chesamel-records', () => {
    expect(undoTicketOf([rec(note)])).toBe(130);
    expect(undoTicketOf([bot(note), { user: { login: 'someone' }, body: note }, { user: null, body: note }])).toBeNull();
    expect(undoTicketOf([bot(undoTicketRecord({ ticket: 99, by: PM_NAME })), rec(note)])).toBe(130);
  });

  test('the dispatcher starts it, and the Role and the Reviewer read it, though chesamel-records wrote it; nothing else of chesamel-records\' does', () => {
    const t = { number: 130, open: true, labels: ['ready-for-agent', 'role:developer'], openBlockers: [] };
    expect(isTrustedTicket({ author: RECORDS, body })).toBe(true);
    expect(notFrontier({ ...t, author: RECORDS, body })).toBeNull();
    expect(isTrustedTicket({ author: RECORDS, body: '## What to build\n\nAnything.' })).toBe(false);
    expect(notFrontier({ ...t, author: RECORDS, body: 'Anything' })).toMatch(/body written by chesamel-records\[bot\]/);
    expect(notFrontier({ ...t, author: RECORDS })).toMatch(/body written by/);
    expect(isTrustedTicket({ author: 'someone', body })).toBe(false);
    expect(notFrontier({ ...t, author: BOT })).toBeNull();
    // The listings that build Tickets carry the body, and the context scripts ask the same question.
    expect(readFileSync('.github/agents/dispatch.ts', 'utf8')).toMatch(/author: i\.user\?\.login \?\? '', body: i\.body, labels: labels\(i\), openBlockers: \[\]/);
    expect(readFileSync('.github/agents/status.ts', 'utf8')).toMatch(/author: i\.user\?\.login \?\? '', body: i\.body, labels: labels\(i\)/);
    expect(readFileSync('.github/agents/context.ts', 'utf8')).toContain('if (!isTrustedTicket({ author, body: issue.body })) throw');
    expect(readFileSync('.github/agents/review-context.ts', 'utf8')).toContain('const trusted = isTrustedTicket({ author, body: issue.body });');
  });

  test('openUndoTicket opens it with the records token, naming its run and press, and opens nothing else', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetch = async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ number: 130 }), { status: 201, headers: { 'content-type': 'application/json' } });
    };
    const o = { token: 'rec-token', repo: 'o/r', run: RUN, fetch };
    expect(await openUndoTicket({ title: 'Undo #77: Footer links', body, labels: ['role:developer'] }, PRESS, o)).toEqual({ number: 130 });
    expect(calls.map((c) => [c.init.method, c.url])).toEqual([['POST', 'https://api.github.com/repos/o/r/issues']]);
    expect((calls[0].init.headers as Record<string, string>).authorization).toBe('Bearer rec-token');
    const sent = JSON.parse(String(calls[0].init.body));
    expect(sent.title).toBe('Undo #77: Footer links');
    expect(sent.labels).toEqual(['role:developer']);
    expect(trustedUndoOf({ author: RECORDS, body: sent.body })).toEqual({ pr: 77, sha: MERGED, thread: THREAD });
    expect(recordBy(sent.body)).toEqual({ run: RUN, ...PRESS });
    calls.length = 0;
    await expect(openUndoTicket({ title: 'x', body: '## What to build', labels: [] }, PRESS, o)).rejects.toThrow(/not an undo ticket/);
    await expect(openUndoTicket({ title: 'x', body: `quoted:\n${body}`, labels: [] }, PRESS, o)).rejects.toThrow(/not an undo ticket/);
    await expect(openUndoTicket({ title: 'x', body, labels: [] }, PRESS, { ...o, token: '' })).rejects.toThrow(NO_RECORDS_TOKEN);
    expect(calls).toHaveLength(0);
  });

  test('postRecord posts the note with the records token', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetch = async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response('{}', { status: 201, headers: { 'content-type': 'application/json' } });
    };
    await postRecord(77, note, PRESS, { token: 'rec-token', repo: 'o/r', run: RUN, fetch });
    expect(calls[0].url).toBe('https://api.github.com/repos/o/r/issues/77/comments');
    expect((calls[0].init.headers as Record<string, string>).authorization).toBe('Bearer rec-token');
    expect(undoTicketOf([rec(JSON.parse(String(calls[0].init.body)).body)])).toBe(130);
  });

  test('slack-undo-run.ts writes both through chesamel-records, never chesamel-bot\'s post()', () => {
    const src = readFileSync('.github/agents/slack-undo-run.ts', 'utf8');
    expect(src).toContain('await openUndoTicket({ title: t.title, body: t.body, labels: roles }, press)');
    expect(src).toContain('await postRecord(pr, undoTicketRecord({ ticket: opened.number, by: ctx.person.name }), press)');
    expect(src).not.toMatch(/post(<[^>]*>)?\('\/issues',/);
    expect(src).not.toMatch(/post\([^\n]*undoTicketRecord\(/);
    // Every reader of the ticket asks trustedUndoOf(); none reads the marker alone.
    expect(src).not.toMatch(/\bundoOf\(/);
    expect(src.match(/trustedUndoOf\(\{ author: issue\.user\?\.login, body: issue\.body \}\)/g)).toHaveLength(2);
  });
});

test.describe("the Policy check: an undo waits for the Project Manager's Approve press (#970)", () => {
  test('without the press it waits, approval only; a green review or their GitHub approval never clears it', () => {
    const undo = { pr: 77, approvedBy: null };
    for (const over of [{}, { agentReviewGreen: true }, { reviews: [{ user: PROJECT_MANAGER, state: 'APPROVED', commit_id: SHA, submitted_at: '2026-12-08T10:00:00Z' }] }]) {
      const result = evaluate(base({ ...over, slackUndo: undo }));
      expect(result.failures.map((f) => f.rule), JSON.stringify(over)).toEqual(['slack-pm-approval']);
      expect(result.approvalOnly).toBe(true);
    }
    const out = report(evaluate(base({ slackUndo: undo })));
    expect(out.title).toBe("Waiting for the Project Manager's Approve in Slack (approval only)");
    expect(out.summary).toContain(APPROVAL_ONLY_MARKER);
    expect(out.summary).toContain('Undoes pull request #77');
  });

  test('their press on the head passes it, and the summary says so', () => {
    const result = evaluate(base({ slackUndo: { pr: 77, approvedBy: PM_NAME } }));
    expect(result.conclusion).toBe('success');
    expect(report(result).summary).toContain(`Approved in Slack by ${PM_NAME} as the Project Manager`);
  });

  test("their list: the same press (run.ts reads it as slackPmApproved too) clears it since #1046", () => {
    const files = [{ filename: 'public/_redirects', status: 'modified' as const }];
    expect(evaluate(base({ files, slackUndo: { pr: 77, approvedBy: PM_NAME } })).failures.map((f) => f.rule)).toEqual(['risky-path']);
    expect(evaluate(base({ files, slackUndo: { pr: 77, approvedBy: PM_NAME }, slackPmApproved: PM_NAME })).conclusion).toBe('success');
  });

  test("the Project Manager's own pull request passes", () => {
    expect(evaluate(base({ author: PROJECT_MANAGER, slackUndo: { pr: 77, approvedBy: null } })).conclusion).toBe('success');
  });

  test('run.ts reads the undo from the ticket, and the press from the comments', () => {
    const run = readFileSync('.github/policy/run.ts', 'utf8');
    expect(run).toContain('input.slackUndo = await slackUndo(pr)');
    // #1248: from chesamel-records' ticket only: the read names the ticket's author, and trustedUndoOf() decides.
    expect(run).toMatch(/const undo = trustedUndoOf\(\{ author: restLogin\(issue\?\.author\), body: issue\?\.body \}\);/);
    expect(run).toContain("const PARENT_WITH_BODY = 'body author { __typename login } parent {");
    expect(run).not.toMatch(/\bundoOf\(/);
  });
});

test.describe("the It's live item and its Undo (#970)", () => {
  test('a live item carries Undo with the pull request and its merge commit, and reads back as an item', () => {
    const msg = pmItemMessage(liveItem({ pr: 77, sha: MERGED, title: 'Footer links', request: 40, repo: REPO }));
    expect(msg.text).toContain("It's live");
    expect(msg.text).toContain('https://github.com/JagpalSinghKooner/chesamel/pull/77');
    expect(msg.text).toContain('Slack request #40');
    expect(msg.text).toContain('undo');
    const actions = msg.blocks.find((b) => (b as { type: string }).type === 'actions') as { elements: { action_id: string; value: string; text: { text: string } }[] };
    expect(actions.elements.map((e) => [e.action_id, e.text.text, e.value])).toEqual([[PM_ACTION.undo, 'Undo', approveValue(77, MERGED)]]);
    expect(msg.metadata).toEqual({ event_type: PM_EVENT_TYPE, event_payload: { kind: 'live', number: 77, pr: true, sha: MERGED } });
    expect(pmItemOf({ bot_id: 'B1', metadata: msg.metadata })).toEqual({ kind: 'live', number: 77, pr: true });
  });

  test('"undo" typed alone is the command; a sentence about it is an answer', () => {
    for (const t of ['undo', 'Undo', ' undo. ', 'UNDO!']) expect(isUndoCommand(t), t).toBe(true);
    for (const t of ['undo the footer please?', "don't undo", 'redo']) expect(isUndoCommand(t), t).toBe(false);
  });

  test("the undo ticket settles a plain git revert, a conflict to needs-human, and the Project Manager's press", () => {
    const t = undoTicket({ pr: 77, sha: MERGED, thread: THREAD, title: 'Footer links', ticket: 61, request: 40, by: PM_NAME });
    expect(undoOf(t.body)).toEqual({ pr: 77, sha: MERGED, thread: THREAD });
    expect(t.title).toBe('Undo #77: Footer links');
    expect(t.body).toContain('## Settled decisions');
    expect(t.body).toContain(`git revert --no-edit ${MERGED}`);
    expect(t.body).toContain('git revert --abort');
    expect(t.body).toContain('needs-human');
    expect(t.body).toContain('Approve');
    // It names no file, so a later merge never marks it stale (#633) while it waits for a slot.
    for (const f of ['docs/changes-from-live.md', 'src/content/pages/about.md', 'tests/pages.ts']) expect(namesFile(t.body, f), f).toBe(false);
  });
});

// ---------------------------------------------------------------- the scripts, against a stand-in GitHub and Slack

type Route = { match: string; method?: string; body: unknown; status?: number };

function runScript(script: string, routes: Route[], env: Record<string, string>, slack: Record<string, unknown> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'slack-undo-'));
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
  appendFileSync(${JSON.stringify(log)}, JSON.stringify({ method, url: String(url), body: init.body ? String(init.body) : '', auth: (init.headers ?? {}).authorization ?? '' }) + '\\n');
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
    const res = spawnSync(process.execPath, ['--import', stub, resolve(`.github/agents/${script}`)], {
      env: { PATH: process.env.PATH, GITHUB_REPOSITORY: 'o/r', GITHUB_TOKEN: 'bot', SLACK_BOT_TOKEN: 'xoxb', ...env },
      encoding: 'utf8',
    });
    let calls: { method: string; url: string; body: string; auth: string }[] = [];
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

// #1248: the slack job's records step hands chesamel-records' token to slack-receive.ts as RECORDS_TOKEN.
const RECORDS_ENV = { RECORDS_TOKEN: 'rec', GITHUB_SERVER_URL: 'https://github.com', GITHUB_RUN_ID: '9', GITHUB_RUN_ATTEMPT: '1' };

function receive(o: { user: string; reply?: boolean; text?: string; action?: { id: string; value: string } }, routes: Route[], slack: Record<string, unknown> = {}, env: Record<string, string> = RECORDS_ENV) {
  const dir = mkdtempSync(join(tmpdir(), 'slack-undo-event-'));
  try {
    const path = join(dir, 'event.json');
    writeFileSync(
      path,
      JSON.stringify({
        sender: { login: 'chesamel-slack[bot]' },
        client_payload: { kind: 'slack', ticket: null, actor: 'chesamel-slack[bot]', message: o.text ?? 'undo', slack: { channel: WEB_PM, thread: THREAD, user: o.user, files: [], reply: o.reply ?? true, ...(o.action ? { action: o.action } : {}) } },
      }),
    );
    return runScript('slack-receive.ts', routes, { GITHUB_EVENT_PATH: path, JOB_TOKEN: 'job', ...env }, slack);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const itemThread = (kind: string, number: number, pr = true) => ({
  'conversations.replies': { ok: true, messages: [{ ts: THREAD, bot_id: 'B0BOT', metadata: { event_type: PM_EVENT_TYPE, event_payload: { kind, number, pr } } }] },
});
const writes = (calls: { method: string; url: string; body: string; auth: string }[]) => calls.filter((c) => c.method !== 'GET' && !c.url.includes('slack.com'));
const path = (c: { url: string }) => c.url.replace('https://api.github.com/repos/o/r', '');
const slackPosts = (calls: { url: string; body: string }[]) => calls.filter((c) => c.url.endsWith('chat.postMessage')).map((c) => JSON.parse(c.body));

const merged = (over: Record<string, unknown> = {}) => ({ number: 77, title: 'Footer links', state: 'closed', merged_at: '2026-12-08T09:00:00Z', merge_commit_sha: MERGED, body: 'Ticket: #61', head: { ref: '61-footer' }, ...over });
const ticket61 = { number: 61, title: 'Footer links', state: 'closed', user: { login: BOT }, labels: [{ name: 'role:developer' }], body: '' };
const undoRoutes = (over: { pull?: Record<string, unknown>; comments?: unknown[]; ticket?: unknown } = {}): Route[] => [
  { match: '/issues/77/comments', body: over.comments ?? [] },
  { match: '/pulls/77', body: merged(over.pull) },
  { match: '/issues/61/parent', body: { number: 40, user: { login: 'chesamel-records[bot]' }, labels: [{ name: 'slack-request' }], body: '' } },
  { match: '/issues/61', body: over.ticket ?? ticket61 },
  { match: '/issues/130/labels', method: 'POST', body: [] },
  { match: '/issues', method: 'POST', body: { number: 130 } },
];

test.describe('slack-receive.ts: Undo in #web-pm (#970)', () => {
  test("Undo opens the reverse as a ticket for the original's Role, ready-for-agent last, and records it once", () => {
    const r = receive({ user: PM, action: { id: PM_ACTION.undo, value: approveValue(77, MERGED) } }, undoRoutes());
    expect(r.status, r.out).toBe(0);
    const w = writes(r.calls);
    expect(w.map((c) => `${c.method} ${path(c)}`)).toEqual(['POST /issues', 'POST /issues/77/comments', 'POST /issues/130/labels']);
    // #1248: the ticket and its note with chesamel-records' token; ready-for-agent with chesamel-bot's.
    expect(w.map((c) => c.auth)).toEqual(['Bearer rec', 'Bearer rec', 'Bearer bot']);
    const opened = JSON.parse(w[0].body);
    expect(opened.labels).toEqual(['role:developer']);
    expect(undoOf(opened.body)).toEqual({ pr: 77, sha: MERGED, thread: THREAD });
    // #1179: both name the run and the press that wrote them.
    for (const c of w.slice(0, 2)) expect(recordBy(JSON.parse(c.body).body)).toEqual({ run: 'https://github.com/o/r/actions/runs/9/attempts/1', user: PM, action: PM_ACTION.undo });
    expect(opened.body).toContain('Slack request #40');
    // The record straight after the ticket, so a second press points to it; ready-for-agent last.
    expect(JSON.parse(w[1].body).body.startsWith(UNDO_TICKET_MARK(130))).toBe(true);
    expect(JSON.parse(w[2].body)).toEqual({ labels: ['ready-for-agent'] });
    expect(slackPosts(r.calls).map((p) => p.text)).toEqual([UNDO_REPLY.started(77, 130)]);
    expect(slackPosts(r.calls)[0].thread_ts).toBe(THREAD);
    // Never automatic, never a merge or a skipped check from here.
    expect(r.calls.some((c) => /\/merge|\/reviews|check-runs/.test(c.url))).toBe(false);
  });

  test('a typed "undo" in the It\'s live thread does the same', () => {
    const r = receive({ user: PM, text: 'undo' }, undoRoutes(), itemThread('live', 77));
    expect(r.status, r.out).toBe(0);
    expect(writes(r.calls).map((c) => `${c.method} ${path(c)}`)).toEqual(['POST /issues', 'POST /issues/77/comments', 'POST /issues/130/labels']);
  });

  test('a second Undo points to the ticket already open, and opens nothing', () => {
    const r = receive({ user: PM, action: { id: PM_ACTION.undo, value: approveValue(77, MERGED) } }, undoRoutes({ comments: [rec(`${UNDO_TICKET_MARK(130)}\nUndo.`)] }));
    expect(r.status, r.out).toBe(0);
    expect(writes(r.calls)).toEqual([]);
    expect(slackPosts(r.calls).map((p) => p.text)).toEqual([UNDO_REPLY.already(77, 130)]);
  });

  test("#1248: a note posted as chesamel-bot (or anyone else) is refused, so it never blocks the Undo", () => {
    for (const note of [bot(`${UNDO_TICKET_MARK(99)}\nUndo.`), { user: { login: 'someone' }, body: `${UNDO_TICKET_MARK(99)}\nUndo.` }]) {
      const r = receive({ user: PM, action: { id: PM_ACTION.undo, value: approveValue(77, MERGED) } }, undoRoutes({ comments: [note] }));
      expect(r.status, r.out).toBe(0);
      expect(writes(r.calls).map((c) => `${c.method} ${path(c)}`)).toEqual(['POST /issues', 'POST /issues/77/comments', 'POST /issues/130/labels']);
      expect(slackPosts(r.calls).map((p) => p.text)).toEqual([UNDO_REPLY.started(77, 130)]);
    }
  });

  test("#1248: without chesamel-records' token nothing is opened, never as chesamel-bot", () => {
    const r = receive({ user: PM, action: { id: PM_ACTION.undo, value: approveValue(77, MERGED) } }, undoRoutes(), {}, {});
    expect(writes(r.calls)).toEqual([]);
    expect(r.out).toContain('RECORDS_TOKEN');
  });

  test('nothing is opened for an unmerged pull request, another merge commit, or a ticket without one Role', () => {
    for (const over of [{ pull: { merged_at: null, merge_commit_sha: null } }, { pull: { merge_commit_sha: SHA } }, { ticket: { ...ticket61, labels: [] } }]) {
      const r = receive({ user: PM, action: { id: PM_ACTION.undo, value: approveValue(77, MERGED) } }, undoRoutes(over));
      expect(r.status, r.out).toBe(0);
      expect(writes(r.calls), JSON.stringify(over)).toEqual([]);
      expect(slackPosts(r.calls)).toHaveLength(1);
    }
  });

  test("someone else's Undo, or \"undo\" in another item's thread, does nothing of the sort", () => {
    const other = receive({ user: 'U0STRANGER1', action: { id: PM_ACTION.undo, value: approveValue(77, MERGED) } }, undoRoutes());
    expect(writes(other.calls)).toEqual([]);
    const question = receive({ user: PM, text: 'undo' }, undoRoutes(), itemThread('question', 61, false));
    expect(question.status, question.out).toBe(0);
    expect(writes(question.calls)).toEqual([]);
    expect(slackPosts(question.calls).map((p) => p.text)).toEqual([UNDO_REPLY.notLive]);
  });
});

test.describe("slack-pm-post.ts: the undo's pull request is put to the Project Manager with Approve (#970)", () => {
  const routes = (o: { files?: string[]; comments?: unknown[]; author?: string } = {}): Route[] => [
    { match: `/commits/${SHA}/check-runs`, body: { check_runs: [{ name: 'Agent review', conclusion: 'success', app: { slug: 'chesamel-bot' } }] } },
    { match: '/pulls/131/files', body: (o.files ?? ['src/content/pages/about.md']).map((filename) => ({ filename, status: 'modified' })) },
    { match: '/pulls/131/reviews', body: [] },
    { match: '/pulls/131', body: { title: 'Undo #77: Footer links', state: 'open', body: 'Ticket: #130', user: { login: BOT }, head: { sha: SHA, ref: '130-undo-77' } } },
    { match: '/issues/131/comments', body: o.comments ?? [] },
    { match: '/issues/130/parent', body: {}, status: 404 },
    { match: '/issues/130', body: { number: 130, title: 'Undo #77: Footer links', state: 'open', user: { login: o.author ?? RECORDS }, labels: [{ name: 'role:developer' }], body: `${undoMark({ pr: 77, sha: MERGED, thread: THREAD })}\n## Parent` } },
  ];
  const env = { MODE: 'pr', PR: '131', SHA };
  const none = { 'conversations.history': { ok: true, messages: [] } };

  test("#1248: an undo ticket posted as chesamel-bot is no undo, so nothing goes to #web-pm off their list", () => {
    const r = runScript('slack-pm-post.ts', routes({ author: BOT }), env, none);
    expect(r.status, r.out).toBe(0);
    expect(slackPosts(r.calls)).toHaveLength(0);
    expect(r.out).toContain("nothing on the Project Manager's list");
  });

  test('after a green review it is posted once per head, with Approve, even off their list', () => {
    const r = runScript('slack-pm-post.ts', routes(), env, none);
    expect(r.status, r.out).toBe(0);
    const posts = slackPosts(r.calls);
    expect(posts).toHaveLength(1);
    expect(posts[0].metadata.event_payload).toEqual({ kind: 'pr-waiting', number: 131, pr: true, sha: SHA });
    const actions = posts[0].attachments[0].blocks.find((b: { type: string }) => b.type === 'actions');
    expect(actions.elements.map((e: { action_id: string; value: string }) => [e.action_id, e.value])).toEqual([[PM_ACTION.approve, approveValue(131, SHA)]]);
    expect(writes(r.calls)).toEqual([]);
    const seen = { 'conversations.history': { ok: true, messages: [{ bot_id: 'B1', metadata: posts[0].metadata }] } };
    expect(slackPosts(runScript('slack-pm-post.ts', routes(), env, seen).calls)).toHaveLength(0);
  });

  test('on their list the same press counts for it (#1046); already pressed, nothing is posted', () => {
    const list = slackPosts(runScript('slack-pm-post.ts', routes({ files: ['public/_redirects'] }), env, none).calls);
    expect(list).toHaveLength(1);
    expect(list[0].text).toContain('your Approve here counts for that too');
    expect(list[0].text).toContain('`public/_redirects`');
    expect(list[0].text).not.toContain('GitHub');
    const pressed = runScript('slack-pm-post.ts', routes({ comments: [rec(webPmApprovalRecord({ sha: SHA, name: PM_NAME }))] }), env, none);
    expect(pressed.status, pressed.out).toBe(0);
    expect(slackPosts(pressed.calls)).toHaveLength(0);
  });
});

test.describe("slack-live.ts: It's live in #web-pm with Undo, then Undone, now live (#970)", () => {
  const live = (pulls: Record<string, unknown>[], routes: Route[]) =>
    runScript('slack-live.ts', [{ match: '/commits?sha=', body: [{ sha: MERGED }] }, { match: `/commits/${MERGED}/pulls`, body: pulls }, ...routes], { SHA: MERGED, RUN_URL: 'https://run', GITHUB_EVENT_NAME: 'push' });

  const REQUEST_THREAD = '1765000000.000100';
  const slackRequest = { number: 40, title: 'R', state: 'open', user: { login: 'chesamel-records[bot]' }, labels: [{ name: 'slack-request' }], body: requestBody({ channel: REQ, thread: REQUEST_THREAD, user: PM, name: PM_NAME, files: [], first: { channel: REQ, thread: REQUEST_THREAD }, words: 'Fix the footer' } as Parameters<typeof requestBody>[0], channels) };

  test("a Slack request's change gets its thread note and one #web-pm item with Undo", () => {
    const r = live([merged()], [
      { match: '/issues/61/parent', body: slackRequest },
      { match: '/issues/77/comments', body: [] },
      { match: '/issues/61', body: ticket61 },
    ]);
    expect(r.status, r.out).toBe(0);
    const items = slackPosts(r.calls).filter((p) => p.channel === WEB_PM);
    expect(items).toHaveLength(1);
    expect(items[0].metadata.event_payload).toEqual({ kind: 'live', number: 77, pr: true, sha: MERGED });
  });

  test('the undo going live tells the Undo thread and the Slack request\'s thread "Undone, now live", once, recorded first', () => {
    const undoPull = { ...merged({ number: 131, title: 'Undo #77: Footer links', body: 'Ticket: #130', head: { ref: '130-undo-77' } }) };
    const undoIssue = { number: 130, title: 'Undo #77: Footer links', state: 'closed', user: { login: RECORDS }, labels: [{ name: 'role:developer' }], body: `${undoMark({ pr: 77, sha: 'd'.repeat(40), thread: THREAD })}\n## Parent` };
    const undone = 'Undone, now live: pull request #77 (Footer links) is taken back on the website.';
    // The original pull request #77, its ticket #61, and #61's parent: Slack request #40 or none.
    const original = (parent: { body: unknown; status?: number }): Route[] => [
      { match: '/pulls/77', body: merged() },
      { match: '/issues/61/parent', ...parent },
    ];
    const routes = (comments: unknown[], parent: { body: unknown; status?: number } = { body: slackRequest }): Route[] => [
      { match: '/issues/130/parent', body: {}, status: 404 },
      { match: '/issues/131/comments', body: comments },
      { match: '/issues/130', body: undoIssue },
      ...original(parent),
    ];
    const r = live([undoPull], routes([]));
    expect(r.status, r.out).toBe(0);
    expect(writes(r.calls).map((c) => `${c.method} ${path(c)}`)).toEqual(['POST /issues/131/comments']);
    expect(JSON.parse(writes(r.calls)[0].body).body.startsWith(UNDONE_MARK(MERGED))).toBe(true);
    const posts = slackPosts(r.calls);
    expect(posts.map((p) => [p.channel, p.thread_ts, p.text])).toEqual([
      [WEB_PM, THREAD, undone],
      [REQ, REQUEST_THREAD, undone],
    ]);
    // No Slack request behind the undone change: #web-pm only.
    const alone = live([undoPull], routes([], { body: {}, status: 404 }));
    expect(alone.status, alone.out).toBe(0);
    expect(slackPosts(alone.calls).map((p) => [p.channel, p.thread_ts])).toEqual([[WEB_PM, THREAD]]);
    // Someone else's ticket carrying the marker tells nothing; since #1248 chesamel-bot's neither.
    for (const login of ['someone', BOT]) {
      const forged = live([undoPull], [{ match: '/issues/130/parent', body: {}, status: 404 }, { match: '/issues/131/comments', body: [] }, { match: '/issues/130', body: { ...undoIssue, user: { login } } }]);
      expect(forged.status, forged.out).toBe(0);
      expect(slackPosts(forged.calls), login).toHaveLength(0);
      expect(writes(forged.calls), login).toEqual([]);
    }
    // Told already: nothing again.
    const again = live([undoPull], routes([bot(`${UNDONE_MARK(MERGED)}\nUndone.`)]));
    expect(slackPosts(again.calls)).toHaveLength(0);
    expect(writes(again.calls)).toEqual([]);
  });
});

test.describe('the wiring (#970)', () => {
  test('the registries carry Undo, and the item kind is known', () => {
    const code = `const m = await import(${JSON.stringify(resolve('.github/agents/slack-pm-receive.ts'))}); console.log(JSON.stringify({ buttons: Object.keys(m.PM_BUTTONS), thread: m.PM_THREAD_COMMANDS.map((c) => c.name) }));`;
    const res = spawnSync(process.execPath, ['--input-type=module', '-e', code], { env: { PATH: process.env.PATH, GITHUB_REPOSITORY: 'o/r', GITHUB_TOKEN: 't' }, encoding: 'utf8' });
    expect(res.status, res.stderr).toBe(0);
    const m = JSON.parse(res.stdout.trim().split('\n').at(-1)!);
    expect(m.buttons).toContain(PM_ACTION.undo);
    expect(m.thread).toContain('undo');
  });

  test("review.yml's web-pm job can read the ticket (Issues read)", () => {
    const wf = parse(readFileSync('.github/workflows/review.yml', 'utf8')) as { jobs: Record<string, { permissions?: Record<string, string> }> };
    expect(wf.jobs['web-pm'].permissions?.issues).toBe('read');
  });

  test('pmApprovedBy reads the press the Approve button writes', () => {
    expect(pmApprovedBy([rec(webPmApprovalRecord({ sha: SHA, name: PM_NAME }))], SHA)).toBe(PM_NAME);
    expect(pmApprovedBy([bot(webPmApprovalRecord({ sha: SHA, name: PM_NAME }))], SHA)).toBeNull();
  });
});
