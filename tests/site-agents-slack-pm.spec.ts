// #865 (ADR-0016 decisions 14 to 16, Pre-settled on #865): #web-pm, the
// Project Manager's channel. What reaches them is posted there, one message per
// item linking its ticket or pull request; their reply in an item's thread is
// written to the ticket and restarts it (anyone else's doesn't); an Approve
// there is trusted by the `Policy check` for every approval wait, their list
// included since #1046 (ADR-0018 decision 3);
// and the weekly Lessons are answered one by one, a Reject dropping one, the
// last answer turning on auto-merge (#1048). Pure rules from .github/agents/slack-pm.ts and
// .github/policy/policy.ts, the scripts against a stand-in GitHub and Slack,
// the workflows that run them and the Worker's 👀.

import { test, expect } from '@playwright/test';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { parse } from 'yaml';
import {
  LESSON_REPLY,
  LESSONS_ANSWERED_MARK,
  LESSONS_POSTED_MARK,
  PM_ACTION,
  PM_EVENT_TYPE,
  PM_REPLY,
  PM_REPLY_MARK,
  alreadyPosted,
  approveValue,
  isPmChannel,
  labelItem,
  lessonAnswerComment,
  lessonAnswerMark,
  lessonAnswers,
  lessonStep,
  lessonValue,
  lessonsOf,
  parseApproveValue,
  parseLessonValue,
  pmItemMessage,
  pmItemOf,
  pmReplyComment,
  pmReplyStep,
  pmStep,
  slackRejects,
  type PmItem,
} from '../.github/agents/slack-pm.ts';
import { BOT, KINDS, PROJECT_MANAGER, isTrustedComment, payloadProblem } from '../.github/agents/engine.ts';
import { parseChannels, parsePeople } from '../.github/agents/slack-intake.ts';
import { BATCH_MARK, numbered, prBody, bodyAfterDrops } from '../.github/agents/consolidation-rules.ts';
import { pmApprovedBy, webPmApprovalRecord } from '../.github/policy/slack-approved.ts';
import { webPmApprovalRecord as agentsCopy } from '../.github/agents/slack-approved.ts';
import { evaluate, report, type ChangedFile, type PolicyInput } from '../.github/policy/policy.ts';
import { onlyWaitsOnPmPress, waitsOnReview } from '../.github/policy/reuse.ts';
import { handle, type Deps, type Env, type Kv } from '../worker/src/relay.ts';
import { recordBy } from '../.github/agents/slack-records.ts';
import { createHmac } from 'node:crypto';

const SHA = 'a'.repeat(40);
const OTHER = 'b'.repeat(40);
const REPO = 'JagpalSinghKooner/chesamel';
const channels = parseChannels(readFileSync('.github/policy/channels.json', 'utf8'));
const people = parsePeople(readFileSync('.github/policy/people.json', 'utf8'));
const PM = people.find((p) => p.kind === 'Project Manager')!.slack;
const WEB_PM = channels.find((c) => c.kind === 'project-manager')!.id;
const REQUEST_CHANNEL = channels.find((c) => c.kind === 'request')!.id;
const STRANGER = 'U0STRANGER1';
const THREAD = '1765100000.000100';
const bot = (body: string) => ({ user: { login: BOT }, body });
// #1131: a press's record (an Approve, a Lesson answer) is chesamel-records'.
const RECORDS = 'chesamel-records[bot]';
const rec = (body: string) => ({ user: { login: RECORDS }, body });

// ---------------------------------------------------------------- the items

test.describe('#web-pm items (#865, decision 16)', () => {
  const base = { number: 123, pr: false, title: 'Footer links', repo: REPO };

  test('each kind links its ticket or pull request and carries metadata naming it', () => {
    const kinds: PmItem[] = [
      { ...base, kind: 'question', text: 'Which logo?' },
      { ...base, kind: 'needs-human' },
      { ...base, kind: 'production-red' },
      { ...base, kind: 'pr-waiting', pr: true },
      { ...base, kind: 'pr-waiting', pr: true, approveSha: SHA },
      { ...base, kind: 'lesson', pr: true, text: 'Read the ticket first.', lesson: { id: 'L2', batch: '2026-12-08', role: 'Developer' } },
    ];
    for (const item of kinds) {
      const m = pmItemMessage(item);
      expect(m.text, item.kind).toContain(`https://github.com/${REPO}/${item.pr ? 'pull' : 'issues'}/123`);
      expect(m.metadata).toEqual({ event_type: PM_EVENT_TYPE, event_payload: { kind: item.kind, number: 123, pr: item.pr, ...(item.approveSha ? { sha: item.approveSha } : {}) } });
      expect(pmItemOf({ bot_id: 'B1', metadata: m.metadata })).toEqual({ kind: item.kind, number: 123, pr: item.pr });
    }
    expect(pmItemMessage(kinds[0]).text).toContain('Which logo?');
    expect(pmItemMessage(kinds[2]).text).toContain('Production is red');
  });

  test('only an Approve-able pull request and a Lesson carry buttons; their list is Approve-able too (#1046)', () => {
    const buttons = (i: PmItem) => (pmItemMessage(i).blocks.find((b) => (b as { type: string }).type === 'actions') as { elements: { action_id: string; value: string }[] } | undefined)?.elements ?? [];
    expect(buttons({ ...base, kind: 'question' })).toEqual([]);
    expect(buttons({ ...base, kind: 'needs-human' })).toEqual([]);
    const list = { ...base, kind: 'pr-waiting' as const, pr: true };
    expect(buttons(list)).toEqual([]);
    const approve = buttons({ ...list, approveSha: SHA });
    expect(approve.map((b) => [b.action_id, b.value])).toEqual([[PM_ACTION.approve, approveValue(123, SHA)]]);
    const onList = pmItemMessage({ ...list, approveSha: SHA, list: { summary: null, files: ['public/_redirects'] } }).text;
    expect(onList).toContain('your Approve here counts for that too');
    expect(onList).not.toContain('GitHub');
    const lesson = buttons({ ...base, kind: 'lesson', pr: true, lesson: { id: 'L2', batch: '2026-12-08', role: 'Developer' } });
    expect(lesson.map((b) => b.action_id)).toEqual([PM_ACTION.lessonApprove, PM_ACTION.lessonReject]);
    expect(parseLessonValue(lesson[1].value)).toEqual({ pr: 123, batch: '2026-12-08', id: 'L2' });
  });

  test('text from a ticket is data: no ping, no link markup', () => {
    const m = pmItemMessage({ ...base, kind: 'question', title: '<!channel> @here', text: 'ask <@U123> & @everyone' });
    expect(m.text).not.toContain('<!channel>');
    expect(m.text).not.toContain('<@U123>');
    expect(m.text).not.toMatch(/@here|@everyone/);
  });

  test("a thread's item is read only from the bot's message with our metadata", () => {
    const metadata = { event_type: PM_EVENT_TYPE, event_payload: { kind: 'question', number: 9, pr: false } };
    expect(pmItemOf({ metadata })).toBeNull(); // a person's post
    expect(pmItemOf({ bot_id: 'B1' })).toBeNull();
    expect(pmItemOf({ bot_id: 'B1', metadata: { ...metadata, event_type: 'other' } })).toBeNull();
    expect(pmItemOf({ bot_id: 'B1', metadata: { event_type: PM_EVENT_TYPE, event_payload: { kind: 'nope', number: 9, pr: false } } })).toBeNull();
    expect(pmItemOf({ bot_id: 'B1', metadata })).toEqual({ kind: 'question', number: 9, pr: false });
  });

  test("a pull request waiting on their list is posted once per head, found in #web-pm's recent messages", () => {
    const item: PmItem = { ...base, kind: 'pr-waiting', pr: true, sha: SHA };
    const posted = { bot_id: 'B1', metadata: pmItemMessage(item).metadata };
    expect(posted.metadata.event_payload).toMatchObject({ sha: SHA });
    expect(alreadyPosted([posted], { kind: 'pr-waiting', number: 123, sha: SHA })).toBe(true);
    expect(alreadyPosted([posted], { kind: 'pr-waiting', number: 123, sha: OTHER })).toBe(false);
    expect(alreadyPosted([posted], { kind: 'pr-waiting', number: 124, sha: SHA })).toBe(false);
    expect(alreadyPosted([{ metadata: posted.metadata }], { kind: 'pr-waiting', number: 123, sha: SHA })).toBe(false);
  });

  test('values round-trip and refuse anything else', () => {
    expect(parseApproveValue(approveValue(7, SHA))).toEqual({ pr: 7, sha: SHA });
    expect(parseApproveValue('7:abc')).toBeNull();
    expect(parseLessonValue(lessonValue(7, '2026-12-08-2', 'L10'))).toEqual({ pr: 7, batch: '2026-12-08-2', id: 'L10' });
    expect(parseLessonValue('7:2026-12-08:X1')).toBeNull();
  });

  test('#web-pm is found by its kind in channels.json', () => {
    expect(isPmChannel(channels, WEB_PM)).toBe(true);
    expect(isPmChannel(channels, REQUEST_CHANNEL)).toBe(false);
  });
});

test.describe('which labels reach #web-pm (#865)', () => {
  const at = { number: 5, pr: false, title: 'T', repo: REPO };
  test("needs-human always; production-red by name; a Requester's question stays in its thread", () => {
    expect(labelItem({ ...at, label: 'needs-human', labels: ['needs-human'] })).toMatchObject({ do: 'post', item: { kind: 'needs-human' } });
    expect(labelItem({ ...at, label: 'needs-human', labels: ['needs-human', 'production-red'] })).toMatchObject({ do: 'post', item: { kind: 'production-red' } });
    expect(labelItem({ ...at, label: 'needs-info', labels: ['needs-info'], question: 'Which one?' })).toMatchObject({ do: 'post', item: { kind: 'question', text: 'Which one?' } });
    // A Slack request's Role ticket: the Requester's question is asked in the thread (#936), the go-ahead is the Project Manager's.
    expect(labelItem({ ...at, label: 'needs-info', labels: ['needs-info'], slackChild: true, requesterQuestion: 'Blue or green?' }).do).toBe('skip');
    expect(labelItem({ ...at, label: 'needs-info', labels: ['needs-info'], slackChild: true, requesterQuestion: null, question: 'Go ahead?' }).do).toBe('post');
    // The request itself: a Requester's round stays in the thread; the Project Manager's round moves here (#961's Pre-settled note).
    expect(labelItem({ ...at, label: 'needs-info', labels: ['needs-info', 'slack-request'], slackRequest: { stage: 'question' } }).do).toBe('skip');
    expect(labelItem({ ...at, label: 'needs-info', labels: ['needs-info', 'slack-request'], slackRequest: { stage: 'pm-question' } }).do).toBe('post');
    expect(labelItem({ ...at, label: 'ready-for-agent', labels: [] }).do).toBe('skip');
  });
});

// ---------------------------------------------------------------- what comes in

test.describe("the Project Manager's reply counts as them (decision 14)", () => {
  const payload = (user: string, o: { reply?: boolean; action?: { id: string; value: string } } = {}) => ({
    message: 'Use the blue one',
    slack: { channel: WEB_PM, thread: THREAD, user, reply: o.reply ?? true, ...(o.action ? { action: o.action } : {}) },
  });

  test('the sender check: only the member ID marked Project Manager acts', () => {
    expect(pmStep(payload(STRANGER), people).do).toBe('ignore');
    expect(pmStep(payload(STRANGER, { action: { id: PM_ACTION.approve, value: approveValue(1, SHA) } }), people).do).toBe('ignore');
    // Someone listed, but not the Project Manager, is still ignored here.
    const listed = [...people, { slack: 'U0REQUESTR1', name: 'Sam', kind: 'Requester' }];
    expect(pmStep(payload('U0REQUESTR1'), listed).do).toBe('ignore');
    expect(pmStep(payload(PM), people)).toEqual({ do: 'reply', text: 'Use the blue one' });
    expect(pmStep(payload(PM, { reply: false }), people)).toEqual({ do: 'command', text: 'Use the blue one' });
    expect(pmStep(payload(PM, { action: { id: 'x', value: 'y' } }), people)).toEqual({ do: 'button', id: 'x', value: 'y' });
  });

  test('a reply restarts exactly what their GitHub comment restarts', () => {
    expect(pmReplyStep({ item: { number: 4, pr: false }, target: { pr: false, labels: ['needs-info'] } }).restart).toBe(true);
    expect(pmReplyStep({ item: { number: 4, pr: false }, target: { pr: false, labels: ['needs-human'] } }).restart).toBe(true);
    expect(pmReplyStep({ item: { number: 4, pr: false }, target: { pr: false, labels: [] } }).restart).toBe(false);
    expect(pmReplyStep({ item: { number: 4, pr: true }, target: { pr: true, labels: ['needs-human'] } }).restart).toBe(false);
  });

  test('the copy on the ticket quotes them as data and says it counts as theirs', () => {
    const c = pmReplyComment('Jagpal', 'Use ``` the blue one', true);
    expect(c.startsWith(PM_REPLY_MARK)).toBe(true);
    expect(c).toContain('counts as their own comment');
    expect(c).toContain('````text\nUse ``` the blue one\n````');
  });

  test('slack-pm-restart: only chesamel-bot sends it, and it needs a ticket', () => {
    expect(KINDS).toContain('slack-pm-restart');
    expect(payloadProblem({ kind: 'slack-pm-restart', ticket: 12, actor: BOT, message: 'x' })).toBeNull();
    expect(payloadProblem({ kind: 'slack-pm-restart', ticket: 12, actor: PROJECT_MANAGER, message: 'x' })).toContain('only');
    expect(payloadProblem({ kind: 'slack-pm-restart', ticket: null, actor: BOT, message: 'x' })).toContain('needs a ticket');
  });

  test('the extension points are there: buttons by action id, commands for later tickets', () => {
    // slack-pm-receive.ts reads GitHub's env on import (github.ts), so it is imported in a child process.
    const code = `const m = await import(${JSON.stringify(resolve('.github/agents/slack-pm-receive.ts'))}); console.log(JSON.stringify({ buttons: Object.keys(m.PM_BUTTONS), commands: m.PM_COMMANDS.length, thread: m.PM_THREAD_COMMANDS.length }));`;
    const res = spawnSync(process.execPath, ['--input-type=module', '-e', code], { env: { PATH: process.env.PATH, GITHUB_REPOSITORY: 'o/r', GITHUB_TOKEN: 't' }, encoding: 'utf8' });
    expect(res.status, res.stderr).toBe(0);
    const out = JSON.parse(res.stdout.trim().split('\n').filter((l) => l.startsWith('{')).at(-1)!);
    expect(out.buttons.sort()).toEqual(Object.values(PM_ACTION).sort());
    expect(out.commands).toBe(3); // #971: the people list (slack-pm-people.ts); #1047: pause and resume
    // #970 registers "undo" in PM_THREAD_COMMANDS (tests/site-agents-slack-undo.spec.ts), #1047 "close" (tests/site-agents-slack-pm-close-pause.spec.ts).
  });
});

// ---------------------------------------------------------------- the Policy check's trust rule

test.describe("the Policy check trusts the Project Manager's Approve in Slack, their list too since #1046 (decision 15, ADR-0018)", () => {
  const file = (filename: string, status: ChangedFile['status'] = 'modified'): ChangedFile => ({ filename, status });
  const pr = (over: Partial<PolicyInput>): PolicyInput => ({ author: BOT, headSha: SHA, body: 'Ticket: #123', commitMessages: ['Work (#123)'], files: [], reviews: [], isChangeRequest: false, ...over });

  test('the record is the Project Manager\'s own, per head, in both copies', () => {
    const record = webPmApprovalRecord({ sha: SHA, name: 'Jagpal' });
    expect(agentsCopy({ sha: SHA, name: 'Jagpal' })).toBe(record);
    expect(record).toContain('Approved in Slack by Jagpal');
    expect(pmApprovedBy([rec(record)], SHA)).toBe('Jagpal');
    expect(pmApprovedBy([rec(record)], OTHER)).toBeNull();
    expect(pmApprovedBy([bot(record)], SHA)).toBeNull();
    expect(pmApprovedBy([{ user: { login: 'someone' }, body: record }], SHA)).toBeNull();
    expect(() => webPmApprovalRecord({ sha: 'abc', name: 'J' })).toThrow();
  });

  test('it clears a design-token wait', () => {
    const tokens = pr({ files: [file('src/styles/theme.css')] });
    expect(evaluate(tokens).conclusion).toBe('failure');
    const cleared = evaluate({ ...tokens, slackPmApproved: 'Jagpal' });
    expect(cleared.conclusion).toBe('success');
    expect(cleared.slackCleared).toBe(true);
    expect(cleared.reviewCleared).toBe(false);
    expect(report(cleared).title).toContain("Project Manager's Approve in Slack");
  });

  test('it clears a Role scope wait', () => {
    const scopes = JSON.parse(readFileSync('site-agents/scopes.json', 'utf8'));
    const scoped = pr({ scope: { scopes, ticket: 123, role: 'seo-specialist', contents: {} }, files: [file('src/components/atoms/Button.astro')] });
    expect(evaluate(scoped).failures.map((f) => f.rule)).toContain('role-scope');
    expect(evaluate({ ...scoped, slackPmApproved: 'Jagpal' }).conclusion).toBe('success');
  });

  test('run.ts looks the record up only when it could turn the check green', () => {
    expect(onlyWaitsOnPmPress(evaluate(pr({ files: [file('src/styles/theme.css')] })))).toBe(true);
    const both = evaluate(pr({ files: [file('src/styles/theme.css'), file('public/_redirects')] }));
    expect(waitsOnReview(both)).toBe(true);
    // #1046: their list is cleared by the press too, so it is looked up here as well.
    expect(onlyWaitsOnPmPress(both)).toBe(true);
    expect(onlyWaitsOnPmPress(evaluate(pr({})))).toBe(false);
    expect(readFileSync('.github/policy/run.ts', 'utf8')).toMatch(/onlyWaitsOnPmPress\(evaluate\(input\)\)\)\s+input\.slackPmApproved = pmApprovedBy\(/);
  });

  test("since #1046 it clears their list (PM_ONLY_PATHS) too, but never production-red", () => {
    for (const path of ['public/_redirects', 'src/data/forms.ts', '.github/workflows/ci.yml', 'site-agents/developer/role.md']) {
      expect(evaluate(pr({ files: [file(path)] })).failures.map((f) => f.rule), path).toEqual(['risky-path']);
      expect(evaluate(pr({ files: [file(path)], slackPmApproved: 'Jagpal' })).conclusion, path).toBe('success');
    }
    const both = evaluate(pr({ files: [file('src/styles/theme.css'), file('public/_redirects')], slackPmApproved: 'Jagpal' }));
    expect(both.conclusion).toBe('success');
    expect(evaluate(pr({ files: [file('src/styles/theme.css')], slackPmApproved: 'Jagpal', productionRed: 9 })).failures.map((f) => f.rule)).toEqual(['production-red']);
  });
});

// ---------------------------------------------------------------- Lessons

test.describe('weekly Lessons in #web-pm (Pre-settled on #865)', () => {
  const lessons = numbered([
    { role: 'developer', title: 'Read the ticket first', text: 'Before any code, read the Settled decisions.', entries: ['site-agents/developer/diary/a.md'] },
    { role: 'company', title: 'Plain words', text: 'Write for a non-technical reader.', entries: ['site-agents/developer/diary/a.md'] },
  ]);
  const body = prBody({ batch: '2026-12-08', lessons, flagged: [], batchEntries: ['site-agents/developer/diary/a.md'], summary: 'S', why: 'w', run: 'r' });

  test('the Lessons are read back from the pull request body, a drop marked', () => {
    const read = lessonsOf(body);
    expect(read.map((l) => [l.id, l.title, l.dropped])).toEqual([
      ['L1', 'Read the ticket first', false],
      ['L2', 'Plain words', false],
    ]);
    expect(read[0].text).toBe('Before any code, read the Settled decisions.');
    expect(read[1].role).toMatch(/^Company Knowledge/);
    expect(lessonsOf(bodyAfterDrops(body, ['L2'])).map((l) => l.dropped)).toEqual([false, true]);
    expect(body).toContain(BATCH_MARK('2026-12-08'));
  });

  test('answers are recorded per Lesson; every Lesson answered says so; a Reject drops', () => {
    const pr = { open: true, lesson: true, batch: '2026-12-08', lessons: lessonsOf(body) };
    const none = new Map();
    // #1132: the Approve button carries the pin of the text it was posted with.
    const pin = (id: string) => pr.lessons.find((l) => l.id === id)!.pin;
    expect(lessonStep({ answer: 'approve', id: 'L1', pin: pin('L1'), batch: '2026-12-08', answers: none, pr })).toEqual({ do: 'record', done: false, approved: ['L1'], rejected: [] });
    const one = lessonAnswers([rec(lessonAnswerComment({ batch: '2026-12-08', id: 'L1', answer: 'approve', name: 'Jagpal', pin: pin('L1') }))], '2026-12-08');
    expect(lessonStep({ answer: 'reject', id: 'L2', batch: '2026-12-08', answers: one, pr })).toEqual({ do: 'record', done: true, approved: ['L1'], rejected: ['L2'] });
    expect(lessonStep({ answer: 'approve', id: 'L1', pin: pin('L1'), batch: '2026-12-08', answers: one, pr })).toEqual({ do: 'reply', text: LESSON_REPLY.already('L1', 'approve') });
    // A rejected Lesson is already dropped: it can't be approved again.
    const rejected = lessonAnswers([rec(lessonAnswerComment({ batch: '2026-12-08', id: 'L2', answer: 'reject', name: 'Jagpal' }))], '2026-12-08');
    expect(lessonStep({ answer: 'approve', id: 'L2', pin: pin('L2'), batch: '2026-12-08', answers: rejected, pr })).toEqual({ do: 'reply', text: LESSON_REPLY.dropped('L2') });
    // Another batch, a closed pull request or an unknown Lesson records nothing.
    expect(lessonStep({ answer: 'approve', id: 'L1', pin: pin('L1'), batch: '2026-12-01', answers: none, pr }).do).toBe('reply');
    expect(lessonStep({ answer: 'approve', id: 'L1', pin: pin('L1'), batch: '2026-12-08', answers: none, pr: { ...pr, open: false } }).do).toBe('reply');
    expect(lessonStep({ answer: 'approve', id: 'L9', batch: '2026-12-08', answers: none, pr }).do).toBe('reply');
  });

  test("only chesamel-records' Reject record drops (#1131), for its batch", () => {
    const reject = lessonAnswerComment({ batch: '2026-12-08', id: 'L2', answer: 'reject', name: 'Jagpal' });
    expect(reject.startsWith(lessonAnswerMark('2026-12-08', 'L2', 'reject'))).toBe(true);
    expect(slackRejects([rec(reject)], '2026-12-08')).toEqual(['L2']);
    expect(slackRejects([{ user: { login: 'someone' }, body: reject }], '2026-12-08')).toEqual([]);
    expect(slackRejects([bot(reject)], '2026-12-08')).toEqual([]);
    expect(slackRejects([rec(reject)], '2026-12-01')).toEqual([]);
    // A later Approve after a Reject never resurrects it in the drop list's eyes? It does change the newest answer:
    expect(slackRejects([rec(reject), rec(lessonAnswerComment({ batch: '2026-12-08', id: 'L1', answer: 'approve', name: 'J' }))], '2026-12-08')).toEqual(['L2']);
  });
});

// ---------------------------------------------------------------- the scripts, against a stand-in GitHub and Slack

type Route = { match: string; method?: string; body: unknown; status?: number };

/** Runs a script with fetch stubbed: GitHub answers from `routes`, Slack from `slack` (else ok); every call is logged. */
function runScript(script: string, routes: Route[], env: Record<string, string>, slack: Record<string, unknown> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'slack-pm-'));
  try {
    const log = join(dir, 'calls.jsonl');
    const stub = join(dir, 'stub.mjs');
    writeFileSync(
      stub,
      `import { appendFileSync } from 'node:fs';
const routes = ${JSON.stringify(routes)};
const slack = ${JSON.stringify(slack)};
const posted = {};
globalThis.setTimeout = ((orig) => (fn, ms, ...a) => orig(fn, 0, ...a))(globalThis.setTimeout);
globalThis.fetch = async (url, init = {}) => {
  const method = init.method ?? 'GET';
  const auth = (init.headers && (init.headers.authorization ?? init.headers.Authorization)) || '';
  appendFileSync(${JSON.stringify(log)}, JSON.stringify({ method, url: String(url), body: init.body ? String(init.body) : '', auth }) + '\\n');
  if (String(url).startsWith('https://slack.com/')) {
    const m = String(url).split('/').pop();
    return new Response(JSON.stringify(slack[m] ?? { ok: true, ts: '1.2' }), { status: 200, headers: { 'content-type': 'application/json' } });
  }
  const path = String(url).split('?')[0];
  // #1131: a comment posted with RECORDS_TOKEN ('rec') is chesamel-records'.
  const login = auth === 'Bearer rec' ? 'chesamel-records[bot]' : 'chesamel-bot[bot]';
  if (method === 'POST' && path.endsWith('/comments')) (posted[path] ??= []).push({ user: { login }, body: JSON.parse(String(init.body)).body });
  const r = routes.find((r) => String(url).includes(r.match) && (r.method ?? 'GET') === method);
  if (r && method === 'GET' && Array.isArray(r.body) && posted[path]) return new Response(JSON.stringify([...r.body, ...posted[path]]), { status: 200, headers: { 'content-type': 'application/json' } });
  if (!r) return new Response(method === 'GET' ? '[]' : '{}', { status: method === 'GET' ? 200 : 201, headers: { 'content-type': 'application/json' } });
  return new Response(JSON.stringify(r.body), { status: r.status ?? 200, headers: { 'content-type': 'application/json' } });
};
`,
    );
    const res = spawnSync(process.execPath, ['--import', stub, resolve(`.github/agents/${script}`)], {
      // #1179: the run each record names (slack-records.ts runUrl()).
      env: { PATH: process.env.PATH, GITHUB_REPOSITORY: 'o/r', GITHUB_TOKEN: 'bot', SLACK_BOT_TOKEN: 'xoxb', GITHUB_SERVER_URL: 'https://github.com', GITHUB_RUN_ID: '555', GITHUB_RUN_ATTEMPT: '1', ...env },
      encoding: 'utf8',
    });
    let calls: { method: string; url: string; body: string; auth?: string }[] = [];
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

/** slack-receive.ts on one #web-pm payload. */
function receive(o: { user: string; reply?: boolean; text?: string; action?: { id: string; value: string } }, routes: Route[], slack: Record<string, unknown> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'slack-pm-event-'));
  try {
    const path = join(dir, 'event.json');
    writeFileSync(
      path,
      JSON.stringify({
        sender: { login: 'chesamel-slack[bot]' },
        client_payload: { kind: 'slack', ticket: null, actor: 'chesamel-slack[bot]', message: o.text ?? 'Use the blue one', slack: { channel: WEB_PM, thread: THREAD, user: o.user, files: [], reply: o.reply ?? true, ...(o.action ? { action: o.action } : {}) } },
      }),
    );
    return runScript('slack-receive.ts', routes, { GITHUB_EVENT_PATH: path, JOB_TOKEN: 'job', RECORDS_TOKEN: 'rec' }, slack);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const itemThread = (kind: string, number: number, pr = false) => ({
  'conversations.replies': { ok: true, messages: [{ ts: THREAD, bot_id: 'B0BOT', metadata: { event_type: PM_EVENT_TYPE, event_payload: { kind, number, pr } } }] },
});
const writes = (calls: { method: string; url: string; body: string; auth?: string }[]) => calls.filter((c) => c.method !== 'GET' && !c.url.includes('slack.com'));

test.describe('slack-receive.ts in #web-pm (#865)', () => {
  test("the Project Manager's reply on a needs-info ticket is written there and restarts it", () => {
    const r = receive({ user: PM }, [{ match: '/issues/42', body: { number: 42, title: 'T', state: 'open', user: { login: BOT }, labels: [{ name: 'needs-info' }], body: '' } }], itemThread('question', 42));
    expect(r.status, r.out).toBe(0);
    const w = writes(r.calls);
    expect(w.map((c) => c.url.replace('https://api.github.com/repos/o/r', ''))).toEqual(['/issues/42/comments', '/dispatches']);
    expect(JSON.parse(w[0].body).body.startsWith(PM_REPLY_MARK)).toBe(true);
    // #1240: written by chesamel-records, so the dispatcher's slack-pm-restart can check it, before the restart is sent.
    expect(w[0].auth).toBe('Bearer rec');
    expect(JSON.parse(w[1].body).client_payload).toMatchObject({ kind: 'slack-pm-restart', ticket: 42, actor: BOT });
    // No "Received", no request opened, and the thread is told.
    const posts = r.calls.filter((c) => c.url.endsWith('chat.postMessage')).map((c) => JSON.parse(c.body).text);
    expect(posts).toEqual(['Written on #42 as your answer, and it restarts.']);
  });

  test("#1240: every context reader still shows the Project Manager's reply, now chesamel-records', and no other chesamel-records comment", () => {
    const RECORDS = 'chesamel-records[bot]';
    const reply = pmReplyComment('Jagpal', 'Use the blue one', true);
    expect(isTrustedComment({ user: { login: RECORDS }, body: reply })).toBe(true);
    expect(isTrustedComment({ user: { login: RECORDS }, body: `quoted:\n${reply}` })).toBe(false);
    expect(isTrustedComment({ user: { login: RECORDS }, body: '<!-- slack-approved: x -->' })).toBe(false);
    expect(isTrustedComment({ user: { login: 'someone' }, body: reply })).toBe(false);
    expect(isTrustedComment({ user: { login: BOT }, body: 'anything' })).toBe(true);
    expect(isTrustedComment({ user: { login: PROJECT_MANAGER }, body: 'anything' })).toBe(true);
    expect(isTrustedComment({ user: null, body: reply })).toBe(false);
    const readers = ['context.ts', 'context-rules.ts', 'coordinator-context.ts', 'designer-context.ts', 'pr-check-context.ts', 'refresh-context.ts', 'review-context.ts'];
    for (const f of readers) {
      const src = readFileSync(`.github/agents/${f}`, 'utf8');
      expect(src, f).toMatch(/comments[^\n]*\.filter\(isTrustedComment\)/);
      expect(src, f).not.toMatch(/comments[^\n]*\.filter\(\(c\) => isTrusted\(c\.user\?\.login\)\)/);
    }
  });

  test("#1240: with no chesamel-records token, the Project Manager's reply is not written and nothing restarts; the run fails, saying so", () => {
    const dir = mkdtempSync(join(tmpdir(), 'slack-pm-norec-'));
    try {
      const path = join(dir, 'event.json');
      writeFileSync(
        path,
        JSON.stringify({
          sender: { login: 'chesamel-slack[bot]' },
          client_payload: { kind: 'slack', ticket: null, actor: 'chesamel-slack[bot]', message: 'Use the blue one', slack: { channel: WEB_PM, thread: THREAD, user: PM, files: [], reply: true } },
        }),
      );
      const r = runScript('slack-receive.ts', [{ match: '/issues/42', body: { number: 42, title: 'T', state: 'open', user: { login: BOT }, labels: [{ name: 'needs-info' }], body: '' } }], { GITHUB_EVENT_PATH: path, JOB_TOKEN: 'job', RECORDS_TOKEN: '' }, itemThread('question', 42));
      expect(r.status).not.toBe(0);
      expect(r.out).toContain('No chesamel-records token');
      expect(writes(r.calls)).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("a reply from anyone else writes and restarts nothing", () => {
    const r = receive({ user: STRANGER }, [], itemThread('question', 42));
    expect(r.status, r.out).toBe(0);
    expect(writes(r.calls)).toEqual([]);
    expect(r.calls.some((c) => c.url.includes('slack.com'))).toBe(false);
  });

  test('a top-level message with no command gets no "Received" and opens nothing', () => {
    const r = receive({ user: PM, reply: false }, []);
    expect(r.status, r.out).toBe(0);
    expect(writes(r.calls)).toEqual([]);
    expect(r.calls.some((c) => c.url.includes('slack.com'))).toBe(false);
  });

  test('Approve on the posted head records it and runs the Policy check again; a moved head records nothing', () => {
    const routes = (sha: string): Route[] => [
      { match: '/pulls/77/files', body: [{ filename: 'public/_redirects', status: 'modified' }] },
      { match: '/pulls/77', body: { state: 'open', head: { sha } } },
    ];
    const ok = receive({ user: PM, action: { id: PM_ACTION.approve, value: approveValue(77, SHA) } }, routes(SHA));
    expect(ok.status, ok.out).toBe(0);
    const w = writes(ok.calls);
    expect(w.map((c) => c.url.replace('https://api.github.com/repos/o/r', ''))).toEqual(['/issues/77/comments', '/actions/workflows/policy.yml/dispatches']);
    expect(pmApprovedBy([rec(JSON.parse(w[0].body).body)], SHA)).toBe(people.find((p) => p.slack === PM)!.name);
    // #1131: the record is posted with chesamel-records' token, never chesamel-bot's.
    expect(w[0].auth).toBe('Bearer rec');
    // #1179: the record names the run that wrote it and the press behind it.
    expect(recordBy(JSON.parse(w[0].body).body)).toEqual({ run: 'https://github.com/o/r/actions/runs/555/attempts/1', user: PM, action: PM_ACTION.approve });
    // Without that token nothing is recorded, and the run says why.
    const none = runScript(
      'slack-receive.ts',
      routes(SHA),
      (() => {
        const dir = mkdtempSync(join(tmpdir(), 'slack-pm-norec-'));
        const path = join(dir, 'event.json');
        writeFileSync(path, JSON.stringify({ sender: { login: 'chesamel-slack[bot]' }, client_payload: { kind: 'slack', ticket: null, actor: 'chesamel-slack[bot]', message: '', slack: { channel: WEB_PM, thread: THREAD, user: PM, files: [], reply: true, action: { id: PM_ACTION.approve, value: approveValue(77, SHA) } } } }));
        return { GITHUB_EVENT_PATH: path, JOB_TOKEN: 'job', RECORDS_TOKEN: '' };
      })(),
    );
    expect(none.status).not.toBe(0);
    expect(none.out).toContain('No chesamel-records token');
    expect(writes(none.calls)).toEqual([]);
    // #1046: the reply never sends them to GitHub, their list or not.
    const said = ok.calls.filter((c) => c.url.endsWith('chat.postMessage')).map((c) => JSON.parse(c.body).text as string);
    expect(said).toEqual([PM_REPLY.approved(77, 'The Policy check runs again.')]);
    const stale = receive({ user: PM, action: { id: PM_ACTION.approve, value: approveValue(77, SHA) } }, routes(OTHER));
    expect(stale.status, stale.out).toBe(0);
    expect(writes(stale.calls)).toEqual([]);
    // Someone else's press does nothing.
    const other = receive({ user: STRANGER, action: { id: PM_ACTION.approve, value: approveValue(77, SHA) } }, routes(SHA));
    expect(writes(other.calls)).toEqual([]);
  });

  test("a Lesson's Reject is recorded for the drop job; the last answer says every Lesson has one", () => {
    const lessons = numbered([
      { role: 'developer', title: 'A', text: 'a', entries: ['x'] },
      { role: 'developer', title: 'B', text: 'b', entries: ['x'] },
    ]);
    const body = prBody({ batch: '2026-12-08', lessons, flagged: [], batchEntries: ['x'], summary: 's', why: 'w', run: 'r' });
    const pull = { number: 90, state: 'open', user: { login: BOT }, head: { ref: 'consolidation-2026-12-08', sha: SHA }, labels: [{ name: 'consolidation' }], body };
    const r = receive({ user: PM, action: { id: PM_ACTION.lessonReject, value: lessonValue(90, '2026-12-08', 'L2') } }, [
      { match: '/pulls/90', body: pull },
      { match: '/issues/90/comments', body: [rec(lessonAnswerComment({ batch: '2026-12-08', id: 'L1', answer: 'approve', name: 'Jagpal' }))] },
    ]);
    expect(r.status, r.out).toBe(0);
    const bodies = writes(r.calls).map((c) => JSON.parse(c.body).body as string);
    expect(bodies[0].startsWith(lessonAnswerMark('2026-12-08', 'L2', 'reject'))).toBe(true);
    // #1131: the answer is chesamel-records'; the "every Lesson has an answer" notice stays chesamel-bot's.
    expect(writes(r.calls)[0].auth).toBe('Bearer rec');
    expect(writes(r.calls)[1].auth).toBe('Bearer bot');
    expect(bodies[1].startsWith(LESSONS_ANSWERED_MARK)).toBe(true);
    expect(bodies[1]).toContain(`@${PROJECT_MANAGER}`);
    // #1048 (ADR-0018 decision 5): the last answer turns on auto-merge and runs the Policy check again;
    // nothing is approved as a GitHub review, and nothing is merged directly.
    const w = writes(r.calls).map((c) => c.url.replace('https://api.github.com/repos/o/r', ''));
    expect(w).toContain('https://api.github.com/graphql');
    expect(JSON.parse(writes(r.calls).find((c) => c.url.endsWith('/graphql'))!.body).query).toContain('enablePullRequestAutoMerge');
    expect(w).toContain('/actions/workflows/policy.yml/dispatches');
    expect(r.calls.some((c) => /\/merge|\/reviews/.test(c.url))).toBe(false);
  });

  test('a Lesson answer that leaves one unanswered turns nothing on and runs no Policy check (#1048)', () => {
    const lessons = numbered([
      { role: 'developer', title: 'A', text: 'a', entries: ['x'] },
      { role: 'developer', title: 'B', text: 'b', entries: ['x'] },
    ]);
    const body = prBody({ batch: '2026-12-08', lessons, flagged: [], batchEntries: ['x'], summary: 's', why: 'w', run: 'r' });
    const pull = { number: 90, state: 'open', user: { login: BOT }, head: { ref: 'consolidation-2026-12-08', sha: SHA }, labels: [{ name: 'consolidation' }], body };
    // #1132: the button carries the pin of the text it was posted with.
    const r = receive({ user: PM, action: { id: PM_ACTION.lessonApprove, value: lessonValue(90, '2026-12-08', 'L1', lessonsOf(body)[0].pin) } }, [
      { match: '/pulls/90', body: pull },
      { match: '/issues/90/comments', body: [] },
    ]);
    expect(r.status, r.out).toBe(0);
    expect(writes(r.calls).map((c) => c.url.replace('https://api.github.com/repos/o/r', ''))).toEqual(['/issues/90/comments']);
    // #1132: the record pins the text that was approved.
    expect((JSON.parse(writes(r.calls)[0].body).body as string).split('\n')[0]).toBe(lessonAnswerMark('2026-12-08', 'L1', 'approve', lessonsOf(body)[0].pin));
  });
});

test.describe('slack-pm-post.ts (#865)', () => {
  test("a needs-human label posts one item in #web-pm, with metadata, linking the ticket", () => {
    const dir = mkdtempSync(join(tmpdir(), 'slack-pm-label-'));
    try {
      const path = join(dir, 'event.json');
      writeFileSync(path, JSON.stringify({ label: { name: 'needs-human' }, issue: { number: 61 } }));
      const r = runScript(
        'slack-pm-post.ts',
        [
          { match: '/issues/61/parent', body: {}, status: 404 },
          { match: '/issues/61/events', body: [{ event: 'labeled', created_at: '2026-12-08T10:00:00Z', label: { name: 'needs-human' } }] },
          { match: '/issues/61/comments', body: [{ id: 1, user: { login: BOT }, created_at: '2026-12-08T10:00:05Z', body: '<!-- x -->\nThe run hit its cap.' }] },
          { match: '/issues/61', body: { number: 61, title: 'Footer', state: 'open', user: { login: BOT }, labels: [{ name: 'needs-human' }], body: '' } },
        ],
        { MODE: 'label', GITHUB_EVENT_PATH: path },
      );
      expect(r.status, r.out).toBe(0);
      const posts = r.calls.filter((c) => c.url.endsWith('chat.postMessage')).map((c) => JSON.parse(c.body));
      expect(posts).toHaveLength(1);
      expect(posts[0].channel).toBe(WEB_PM);
      expect(posts[0].metadata).toEqual({ event_type: PM_EVENT_TYPE, event_payload: { kind: 'needs-human', number: 61, pr: false } });
      expect(posts[0].text).toContain('https://github.com/o/r/issues/61');
      expect(posts[0].text).toContain('The run hit its cap.');
      expect(posts[0].text).not.toContain('<!--');
      expect(writes(r.calls)).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("a pull request's needs-human beside its ticket's makes one item, the ticket's", () => {
    const dir = mkdtempSync(join(tmpdir(), 'slack-pm-pr-label-'));
    try {
      const path = join(dir, 'event.json');
      writeFileSync(path, JSON.stringify({ label: { name: 'needs-human' }, pull_request: { number: 77 } }));
      const pr = { number: 77, title: 'Footer (#61)', state: 'open', user: { login: BOT }, labels: [{ name: 'needs-human' }], body: 'Ticket: #61', pull_request: {} };
      const ticket = (labelled: boolean) => ({ number: 61, title: 'Footer', state: 'open', user: { login: BOT }, labels: labelled ? [{ name: 'needs-human' }] : [], body: '' });
      const routes = (labelled: boolean): Route[] => [
        { match: '/pulls/77', body: { body: 'Ticket: #61', head: { ref: '61-footer' } } },
        { match: '/issues/77', body: pr },
        { match: '/issues/61/parent', body: {}, status: 404 },
        { match: '/issues/61/events', body: [] },
        { match: '/issues/61/comments', body: [] },
        { match: '/issues/61', body: ticket(labelled) },
      ];
      const both = runScript('slack-pm-post.ts', routes(true), { MODE: 'label', GITHUB_EVENT_PATH: path });
      expect(both.status, both.out).toBe(0);
      expect(both.calls.some((c) => c.url.includes('slack.com'))).toBe(false);
      const alone = runScript('slack-pm-post.ts', routes(false), { MODE: 'label', GITHUB_EVENT_PATH: path });
      expect(alone.status, alone.out).toBe(0);
      const posts = alone.calls.filter((c) => c.url.endsWith('chat.postMessage')).map((c) => JSON.parse(c.body));
      expect(posts.map((p) => p.metadata.event_payload)).toEqual([{ kind: 'needs-human', number: 61, pr: false }]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('a pull request on their list, with a green review, is posted once per head and only then', () => {
    const routes = (o: { author?: string; review?: string; files?: string[]; approved?: boolean; body?: string } = {}): Route[] => [
      { match: `/commits/${SHA}/check-runs`, body: { check_runs: [{ name: 'Agent review', conclusion: o.review ?? 'success', app: { slug: 'chesamel-bot' } }] } },
      { match: '/pulls/88/files', body: (o.files ?? ['public/_redirects']).map((filename) => ({ filename, status: 'modified' })) },
      { match: '/pulls/88/reviews', body: o.approved ? [{ user: { login: PROJECT_MANAGER }, state: 'APPROVED', commit_id: SHA }] : [] },
      { match: '/pulls/88', body: { title: 'Redirects', state: 'open', body: o.body ?? null, user: { login: o.author ?? BOT }, head: { sha: SHA } } },
    ];
    const posts = (r: ReturnType<typeof runScript>) => r.calls.filter((c) => c.url.endsWith('chat.postMessage')).map((c) => JSON.parse(c.body));
    const env = { MODE: 'pr', PR: '88', SHA };
    const ok = runScript('slack-pm-post.ts', routes(), env, { 'conversations.history': { ok: true, messages: [] } });
    expect(ok.status, ok.out).toBe(0);
    expect(posts(ok)).toHaveLength(1);
    expect(posts(ok)[0].metadata.event_payload).toEqual({ kind: 'pr-waiting', number: 88, pr: true, sha: SHA });
    // #1046 (ADR-0018 decision 3): Approve on the head, counting for their list too; no summary, so the files.
    const actions = posts(ok)[0].attachments[0].blocks.find((b: { type: string }) => b.type === 'actions');
    expect(actions.elements.map((e: { action_id: string; value: string }) => [e.action_id, e.value])).toEqual([[PM_ACTION.approve, approveValue(88, SHA)]]);
    expect(posts(ok)[0].text).toContain('`public/_redirects`');
    expect(posts(ok)[0].text).not.toContain('GitHub');
    const summarised = runScript('slack-pm-post.ts', routes({ body: '## For the Project Manager\n\nThis moves two old addresses.\n\nTicket: #61' }), env, { 'conversations.history': { ok: true, messages: [] } });
    expect(posts(summarised)[0].text).toContain('>This moves two old addresses.');
    expect(posts(summarised)[0].text).not.toContain('Ticket: #61');
    expect(writes(ok.calls)).toEqual([]);
    const seen = { ok: true, messages: [{ bot_id: 'B1', metadata: posts(ok)[0].metadata }] };
    expect(posts(runScript('slack-pm-post.ts', routes(), env, { 'conversations.history': seen }))).toHaveLength(0);
    // A Slack request's pull request is pr-check-apply.ts's to post, with its Preview.
    const slackPr: Route[] = [
      { match: '/issues/61/parent', body: { number: 40, state: 'open', user: { login: BOT }, labels: [{ name: 'slack-request' }], body: '' } },
      { match: '/pulls/88', body: { title: 'Redirects', state: 'open', body: 'Ticket: #61', user: { login: BOT }, head: { sha: SHA, ref: '61-redirects' } } },
      ...routes(),
    ];
    expect(posts(runScript('slack-pm-post.ts', slackPr, env, { 'conversations.history': { ok: true, messages: [] } }))).toHaveLength(0);
    for (const o of [{ review: 'failure' }, { files: ['src/styles/theme.css'] }, { approved: true }, { author: PROJECT_MANAGER }]) {
      const r = runScript('slack-pm-post.ts', routes(o), env, { 'conversations.history': { ok: true, messages: [] } });
      expect(r.status, r.out).toBe(0);
      expect(posts(r), JSON.stringify(o)).toHaveLength(0);
    }
  });

  test('a Lesson pull request gets one message per Lesson, then its marker, once', () => {
    const lessons = numbered([
      { role: 'developer', title: 'A', text: 'a', entries: ['x'] },
      { role: 'company', title: 'B', text: 'b', entries: ['x'] },
    ]);
    const body = prBody({ batch: '2026-12-08', lessons, flagged: [], batchEntries: ['x'], summary: 's', why: 'w', run: 'r' });
    const pull = { number: 90, title: 'Lessons', state: 'open', user: { login: BOT }, head: { ref: 'consolidation-2026-12-08', sha: SHA }, labels: [{ name: 'consolidation' }], body };
    const first = runScript('slack-pm-post.ts', [{ match: '/pulls?state=open', body: [pull] }], { MODE: 'lessons' });
    expect(first.status, first.out).toBe(0);
    const posts = first.calls.filter((c) => c.url.endsWith('chat.postMessage')).map((c) => JSON.parse(c.body));
    expect(posts.map((p) => p.metadata.event_payload)).toEqual([
      { kind: 'lesson', number: 90, pr: true },
      { kind: 'lesson', number: 90, pr: true },
    ]);
    expect(posts[1].text).toContain('every Role');
    expect(JSON.parse(writes(first.calls)[0].body).body.startsWith(LESSONS_POSTED_MARK)).toBe(true);
    const again = runScript('slack-pm-post.ts', [{ match: '/pulls?state=open', body: [pull] }, { match: '/issues/90/comments', body: [bot(`${LESSONS_POSTED_MARK}\nAsked.`)] }], { MODE: 'lessons' });
    expect(again.calls.some((c) => c.url.includes('slack.com'))).toBe(false);
  });
});

// ---------------------------------------------------------------- the workflows and the Worker

test.describe('the workflows (#865)', () => {
  const wf = (f: string) => parse(readFileSync(`.github/workflows/${f}`, 'utf8'));

  test("status.yml's web-pm job: chesamel-bot's needs-info and needs-human, on issues and pull requests, reads only", () => {
    const job = wf('status.yml').jobs['web-pm'];
    expect(job.if).toContain("github.event.sender.login == 'chesamel-bot[bot]'");
    expect(job.if).toContain('needs-info');
    expect(job.if).toContain('pull_request_target');
    expect(job.permissions).toEqual({ issues: 'read', 'pull-requests': 'read' });
    expect(job.environment).toBe('agents');
    expect(JSON.stringify(job.steps)).toContain('slack-pm-post.ts');
  });

  test('review.yml tells #web-pm after each verdict, reading only; policy.yml is unchanged (#377)', () => {
    const job = wf('review.yml').jobs['web-pm'];
    expect(job.needs).toEqual(['gate', 'verdict']);
    // #970: Issues read, for an undo's ticket and the Project Manager's press.
    expect(job.permissions).toEqual({ checks: 'read', 'pull-requests': 'read', issues: 'read' });
    expect(job.environment).toBe('agents');
    const run = job.steps.find((s: { run?: string }) => s.run === 'node .github/agents/slack-pm-post.ts');
    expect(run.env).toMatchObject({ MODE: 'pr', PR: '${{ needs.gate.outputs.pr }}', SHA: '${{ needs.gate.outputs.sha }}' });
    expect(Object.keys(wf('policy.yml').jobs).sort()).toEqual(['policy', 'relay']);
  });

  test("consolidation.yml asks each Lesson in #web-pm and drops chesamel-bot's Reject records, with no cron change", () => {
    const w = wf('consolidation.yml');
    expect(JSON.stringify(w.jobs.apply.steps)).toContain('slack-pm-post.ts');
    expect(w.jobs.answer.if).toContain("startsWith(github.event.comment.body, '<!-- slack-lesson: ')");
    // Only a Reject's record starts the drop job; an Approve's starts nothing.
    expect(w.jobs.answer.if).toContain("contains(github.event.comment.body, ' reject -->')");
    expect(w.on.schedule).toEqual([{ cron: '7 6 * * *' }]);
  });

  test('the dispatcher restarts on slack-pm-restart as on the Project Manager\'s restart', () => {
    expect(readFileSync('.github/agents/dispatch.ts', 'utf8')).toMatch(/kind === 'slack-pm-restart'\) await restart\(/);
  });
});

test.describe('the Worker: #web-pm takes no requests, so no 👀 (#865)', () => {
  const SECRET = 'test-signing-secret';
  const NOW = 1765100000;
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const PKCS1 = privateKey.export({ type: 'pkcs1', format: 'pem' }).toString();
  const kv: Kv = { get: async () => null, put: async () => {} };

  async function send(channel: string) {
    const calls: string[] = [];
    const env: Env = { SLACK_SIGNING_SECRET: SECRET, SLACK_BOT_TOKEN: 'x', CHESAMEL_SLACK_APP_ID: '1', CHESAMEL_SLACK_PRIVATE_KEY: PKCS1, SLACK_EVENTS: kv, GITHUB_REPOSITORY: REPO, ALERT_CHANNEL: WEB_PM };
    const deps: Deps = {
      now: () => NOW,
      log: () => {},
      fetch: async (url) => {
        calls.push(url);
        if (url.startsWith('https://slack.com/api/')) return Response.json({ ok: true });
        if (url.endsWith(`/repos/${REPO}/installation`)) return Response.json({ id: 42 });
        if (url.endsWith('/access_tokens')) return Response.json({ token: 't' });
        if (url.includes('people.json')) return new Response(JSON.stringify({ people: [{ slack: PM, name: 'J', kind: 'Project Manager' }] }));
        if (url.endsWith('/dispatches')) return new Response(null, { status: 204 });
        return new Response('', { status: 404 });
      },
    };
    const raw = JSON.stringify({ type: 'event_callback', event_id: `Ev${channel}`, event: { type: 'message', channel, channel_type: 'group', user: PM, text: 'hi', ts: THREAD } });
    const sig = `v0=${createHmac('sha256', SECRET).update(`v0:${NOW}:${raw}`).digest('hex')}`;
    const pending: Promise<unknown>[] = [];
    await handle(new Request('https://relay.example/slack', { method: 'POST', headers: { 'content-type': 'application/json', 'x-slack-request-timestamp': String(NOW), 'x-slack-signature': sig }, body: raw }), env, { waitUntil: (p) => void pending.push(p) }, deps);
    await Promise.all(pending);
    return calls;
  }

  test('a top-level post in #web-pm is passed on without 👀; one in a Request Channel still gets it', async () => {
    const pm = await send(WEB_PM);
    expect(pm.some((u) => u.endsWith('reactions.add'))).toBe(false);
    expect(pm.some((u) => u.endsWith('/dispatches'))).toBe(true);
    const req = await send(REQUEST_CHANNEL);
    expect(req.some((u) => u.endsWith('reactions.add'))).toBe(true);
  });
});
