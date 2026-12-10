import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parse } from 'yaml';
import { BOT, PROJECT_MANAGER as PM, toPayload } from '../.github/agents/engine.ts';
import {
  ACTIONS_BOT,
  DISPATCH_SENDERS,
  commentProblem,
  pmReplyProblem,
  proofNeeded,
  resumeMessage,
  resumeProblem,
  senderProblem,
  unlabelMessage,
  unlabelProblem,
  webPmResumeMessage,
  webPmResumeProblem,
} from '../.github/agents/dispatch-sender.ts';
import { pmPressRecord } from '../.github/agents/slack-pm-close-pause.ts';
import { pmReplyComment } from '../.github/agents/slack-pm.ts';

// #1163 (ADR-0019 decision 6, H1 on #1134): the dispatcher believes GitHub's
// sender, never the payload's actor, and reads the Project Manager's own event
// again before a restart or a GitHub-side resume.

const COMMENT_URL = 'https://github.com/owner/repo/issues/85#issuecomment-1';

test.describe('who may send each kind', () => {
  test('the allow-list is the Project Manager, chesamel-bot and the job token', () => {
    expect([...DISPATCH_SENDERS]).toEqual([PM, BOT, ACTIONS_BOT]);
    expect(senderProblem('ready', 'someone-else')).toMatch(/isn't/);
    expect(senderProblem('merged', 'chesamel-slack[bot]')).toMatch(/isn't/);
    expect(senderProblem('fix', 'chesamel-maintainer[bot]')).toMatch(/isn't/);
    expect(senderProblem('merged', '')).toMatch(/isn't/);
    for (const s of DISPATCH_SENDERS) expect(senderProblem('freed', s)).toBeNull();
  });

  test('chesamel-bot never sends a restart, whatever actor the payload claims', () => {
    expect(senderProblem('restart', BOT)).toMatch(/only github-actions\[bot\] or JagpalSinghKooner/);
    expect(senderProblem('restart', ACTIONS_BOT)).toBeNull();
    expect(senderProblem('restart', PM)).toBeNull();
  });

  test("the Slack kinds stay chesamel-bot's, checked by the real sender (answer B)", () => {
    expect(senderProblem('slack-pm-restart', BOT)).toBeNull();
    expect(senderProblem('slack-pm-restart', ACTIONS_BOT)).not.toBeNull();
    expect(senderProblem('slack-pm-restart', PM)).not.toBeNull();
    expect(senderProblem('slack-restart', BOT)).toBeNull();
    expect(senderProblem('slack-restart', ACTIONS_BOT)).not.toBeNull();
    // review.yml's verdict sends slack-check on its job token.
    expect(senderProblem('slack-check', ACTIONS_BOT)).toBeNull();
    expect(senderProblem('slack-check', PM)).not.toBeNull();
    expect(senderProblem('resume', BOT)).toBeNull();
  });
});

test.describe("what the dispatcher reads again", () => {
  test("the forwarder's messages are the ones the proof reads", () => {
    const issue = { number: 85, labels: [{ name: 'needs-human' }] };
    expect(toPayload('issues', { action: 'unlabeled', sender: { login: PM }, label: { name: 'needs-human' }, issue })?.message).toBe(unlabelMessage(85));
    expect(toPayload('issues', { action: 'closed', sender: { login: PM }, issue: { number: 7, labels: [{ name: 'paused' }] } })?.message).toBe(resumeMessage(7));
    expect(toPayload('issues', { action: 'closed', sender: { login: BOT }, issue: { number: 7, labels: [{ name: 'paused' }] } })).toBeNull();
  });

  test('restart and a GitHub-side resume need the Project Manager’s own event; other kinds don’t', () => {
    expect(proofNeeded({ kind: 'restart', ticket: 85, message: COMMENT_URL }, ACTIONS_BOT)).toEqual({ read: 'comment', ticket: 85, comment: 1 });
    expect(proofNeeded({ kind: 'restart', ticket: 85, message: unlabelMessage(85) }, ACTIONS_BOT)).toEqual({ read: 'unlabel', ticket: 85 });
    expect(proofNeeded({ kind: 'restart', ticket: 86, message: COMMENT_URL }, ACTIONS_BOT).read).toBe('impossible');
    expect(proofNeeded({ kind: 'restart', ticket: 85, message: 'Try again' }, PM).read).toBe('impossible');
    expect(proofNeeded({ kind: 'resume', ticket: null, message: resumeMessage(7) }, ACTIONS_BOT)).toEqual({ read: 'resume', issue: 7 });
    expect(proofNeeded({ kind: 'resume', ticket: null, message: 'anything' }, ACTIONS_BOT).read).toBe('impossible');
    expect(proofNeeded({ kind: 'ready', ticket: 85, message: '' }, ACTIONS_BOT)).toEqual({ read: 'none' });
  });

  test("#1240: chesamel-bot's #web-pm resume and slack-pm-restart need chesamel-records' record of the press", () => {
    expect(webPmResumeMessage([7])).toBe('#7 closed from #web-pm (#1047)');
    expect(proofNeeded({ kind: 'resume', ticket: null, message: webPmResumeMessage([7]) }, BOT)).toEqual({ read: 'web-pm-resume', issues: [7] });
    expect(proofNeeded({ kind: 'resume', ticket: null, message: webPmResumeMessage([7, 9]) }, BOT)).toEqual({ read: 'web-pm-resume', issues: [7, 9] });
    expect(proofNeeded({ kind: 'resume', ticket: null, message: 'anything' }, BOT).read).toBe('impossible');
    // The forwarder's message from chesamel-bot isn't the #web-pm resume either.
    expect(proofNeeded({ kind: 'resume', ticket: null, message: resumeMessage(7) }, BOT).read).toBe('impossible');
    expect(proofNeeded({ kind: 'slack-pm-restart', ticket: 42, message: '#42: the Project Manager answered in #web-pm (#865)' }, BOT)).toEqual({ read: 'pm-reply', ticket: 42 });
    expect(proofNeeded({ kind: 'slack-pm-restart', ticket: null, message: '' }, BOT).read).toBe('impossible');
  });

  const record = (login: string, body: string, created_at: string) => ({ user: { login }, body, created_at });
  const RECORDS = 'chesamel-records[bot]';

  test('#1240: a #web-pm resume counts only with a chesamel-records resume record on that issue, newer than the pause it lifts', () => {
    const closed = { number: 7, state: 'closed', labels: [{ name: 'paused' }], created_at: '2026-12-10T08:00:00Z' };
    const resume = pmPressRecord({ press: 'resume', issue: 7, name: 'Jagpal' });
    const paused = { event: 'labeled', label: { name: 'paused' }, actor: { login: BOT }, created_at: '2026-12-10T08:00:00Z' };
    expect(webPmResumeProblem(closed, [paused], [record(RECORDS, resume, '2026-12-10T10:00:00Z')])).toBeNull();
    expect(webPmResumeProblem(closed, [paused], [])).toMatch(/no chesamel-records\[bot\] record/);
    // A copy posted as chesamel-bot, a record for another issue, or another press: none counts.
    expect(webPmResumeProblem(closed, [paused], [record(BOT, resume, '2026-12-10T10:00:00Z')])).toMatch(/no chesamel-records/);
    expect(webPmResumeProblem(closed, [paused], [record(RECORDS, pmPressRecord({ press: 'resume', issue: 8, name: 'J' }), '2026-12-10T10:00:00Z')])).toMatch(/no chesamel-records/);
    expect(webPmResumeProblem(closed, [paused], [record(RECORDS, pmPressRecord({ press: 'pause', issue: 7, name: 'J' }), '2026-12-10T10:00:00Z')])).toMatch(/no chesamel-records/);
    // Older than the pause it would lift: a later `paused` label, a reopen (pause.yml's put-back), or the issue's creation.
    expect(webPmResumeProblem(closed, [paused, { ...paused, created_at: '2026-12-10T11:00:00Z' }], [record(RECORDS, resume, '2026-12-10T10:00:00Z')])).toMatch(/older than the pause/);
    expect(webPmResumeProblem(closed, [paused, { event: 'reopened', actor: { login: BOT }, created_at: '2026-12-10T11:00:00Z' }], [record(RECORDS, resume, '2026-12-10T10:00:00Z')])).toMatch(/older than the pause/);
    expect(webPmResumeProblem({ ...closed, created_at: '2026-12-10T12:00:00Z' }, [], [record(RECORDS, resume, '2026-12-10T10:00:00Z')])).toMatch(/older than the pause/);
    expect(webPmResumeProblem({ ...closed, state: 'open' }, [paused], [record(RECORDS, resume, '2026-12-10T10:00:00Z')])).toMatch(/still pauses/);
    expect(webPmResumeProblem(null, [], [])).toMatch(/isn't on GitHub/);
  });

  test("#1240: slack-pm-restart counts only with chesamel-records' copy of the Project Manager's #web-pm reply, newer than the ticket's newest stop", () => {
    const reply = pmReplyComment('Jagpal', 'Use the blue one', true);
    const stopAt = (name: string, at: string) => ({ event: 'labeled', label: { name }, actor: { login: BOT }, created_at: at });
    expect(pmReplyProblem(85, [stopAt('needs-info', '2026-12-10T09:00:00Z')], [record(RECORDS, reply, '2026-12-10T10:00:00Z')])).toBeNull();
    expect(pmReplyProblem(85, [stopAt('needs-info', '2026-12-10T09:00:00Z')], [])).toMatch(/no chesamel-records\[bot\] record/);
    // chesamel-bot's copy, or the reply's words without its marker first, never counts.
    expect(pmReplyProblem(85, [], [record(BOT, reply, '2026-12-10T10:00:00Z')])).toMatch(/no chesamel-records/);
    expect(pmReplyProblem(85, [], [record(RECORDS, `quoted:\n${reply}`, '2026-12-10T10:00:00Z')])).toMatch(/no chesamel-records/);
    // An older reply answers an earlier stop.
    expect(pmReplyProblem(85, [stopAt('needs-info', '2026-12-10T09:00:00Z'), stopAt('needs-human', '2026-12-10T11:00:00Z')], [record(RECORDS, reply, '2026-12-10T10:00:00Z')])).toMatch(/earlier stop/);
    // The newest reply is the one judged.
    expect(pmReplyProblem(85, [stopAt('needs-human', '2026-12-10T11:00:00Z')], [record(RECORDS, reply, '2026-12-10T10:00:00Z'), record(RECORDS, reply, '2026-12-10T12:00:00Z')])).toBeNull();
  });

  const stop = (name: string, at: string) => ({ event: 'labeled', label: { name }, actor: { login: BOT }, created_at: at });
  const own = { user: { login: PM }, issue_url: 'https://api.github.com/repos/owner/repo/issues/85', created_at: '2026-12-10T10:00:00Z' };

  test("a comment restart counts only for the Project Manager's comment on that ticket, newer than its stop", () => {
    expect(commentProblem(own, 85, [stop('needs-info', '2026-12-10T09:00:00Z')])).toBeNull();
    expect(commentProblem(null, 85, [])).toMatch(/isn't on GitHub/);
    expect(commentProblem({ ...own, user: { login: BOT } }, 85, [])).toMatch(/chesamel-bot\[bot\]'s/);
    expect(commentProblem({ ...own, issue_url: own.issue_url.replace('/85', '/86') }, 85, [])).toMatch(/another issue/);
    // Replaying an old answer against a later stop.
    expect(commentProblem(own, 85, [stop('needs-info', '2026-12-10T09:00:00Z'), stop('needs-human', '2026-12-10T11:00:00Z')])).toMatch(/earlier stop/);
  });

  test("an unlabel restart counts only when the newest needs-human event is the Project Manager's removal", () => {
    const off = (login: string, at: string) => ({ event: 'unlabeled', label: { name: 'needs-human' }, actor: { login }, created_at: at });
    expect(unlabelProblem(85, [stop('needs-human', '2026-12-10T09:00:00Z'), off(PM, '2026-12-10T10:00:00Z')])).toBeNull();
    expect(unlabelProblem(85, [stop('needs-human', '2026-12-10T09:00:00Z'), off(BOT, '2026-12-10T10:00:00Z')])).toMatch(/not JagpalSinghKooner/);
    expect(unlabelProblem(85, [off(PM, '2026-12-10T09:00:00Z'), stop('needs-human', '2026-12-10T10:00:00Z')])).toMatch(/isn't its removal/);
    expect(unlabelProblem(85, [])).toMatch(/isn't its removal/);
  });

  test("a GitHub-side resume counts only when the Project Manager's close or unlabel ended the pause", () => {
    const closed = { number: 7, state: 'closed', labels: [{ name: 'paused' }] };
    const ev = (event: string, login: string, at: string, label?: string) => ({ event, actor: { login }, created_at: at, ...(label ? { label: { name: label } } : {}) });
    expect(resumeProblem(closed, [ev('labeled', BOT, '2026-12-10T09:00:00Z', 'paused'), ev('closed', PM, '2026-12-10T10:00:00Z')])).toBeNull();
    expect(resumeProblem({ ...closed, state: 'open', labels: [] }, [ev('unlabeled', PM, '2026-12-10T10:00:00Z', 'paused')])).toBeNull();
    expect(resumeProblem(closed, [ev('closed', BOT, '2026-12-10T10:00:00Z')])).toMatch(/not JagpalSinghKooner/);
    expect(resumeProblem({ ...closed, state: 'open' }, [ev('closed', PM, '2026-12-10T10:00:00Z')])).toMatch(/still pauses/);
    expect(resumeProblem(null, [])).toMatch(/isn't on GitHub/);
  });
});

// dispatch.ts itself, on a stand-in GitHub that records every call.
const FAKE = `
import { appendFileSync } from 'node:fs';
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(String(input));
  const method = init.method ?? 'GET';
  const path = url.pathname.replace(/^\\/repos\\/owner\\/repo/, '') + url.search;
  appendFileSync(process.env.FAKE_LOG, JSON.stringify({ method, path }) + '\\n');
  const ticket = { number: 85, title: 'T', state: 'open', user: { login: 'JagpalSinghKooner' }, body: '', labels: [{ name: 'role:developer' }, { name: 'needs-info' }] };
  if (method === 'GET' && path === '/actions/workflows?per_page=100') return json({ workflows: [{ path: '.github/workflows/role-developer.yml', state: 'active' }] });
  if (method === 'GET' && path === '/issues/comments/1') return json({ user: { login: process.env.FAKE_AUTHOR }, issue_url: 'https://api.github.com/repos/owner/repo/issues/85', created_at: '2026-12-10T10:00:00Z' });
  if (method === 'GET' && path.startsWith('/issues/85/events')) return json([{ event: 'labeled', label: { name: 'needs-info' }, actor: { login: 'chesamel-bot[bot]' }, created_at: '2026-12-10T09:00:00Z' }]);
  // Every open-issue list by label is empty (paused, the stop labels a resume reads, agent-pr).
  if (method === 'GET' && path.startsWith('/issues?state=open&labels=')) return json([]);
  if (method === 'GET' && path === '/issues/85') return json(ticket);
  // #1240: the records the #web-pm kinds need, from FAKE_COMMENTS; #7 a paused issue the #web-pm resume closed.
  if (method === 'GET' && (path.startsWith('/issues/85/comments') || path.startsWith('/issues/7/comments'))) return json(JSON.parse(process.env.FAKE_COMMENTS || '[]'));
  if (method === 'GET' && path === '/issues/7') return json({ number: 7, title: 'P', state: 'closed', user: { login: 'chesamel-bot[bot]' }, body: '', labels: [{ name: 'paused' }], created_at: '2026-12-10T08:00:00Z' });
  if (method === 'GET' && path.startsWith('/issues/7/events')) return json([{ event: 'labeled', label: { name: 'paused' }, actor: { login: 'chesamel-bot[bot]' }, created_at: '2026-12-10T08:00:00Z' }, { event: 'closed', actor: { login: 'chesamel-bot[bot]' }, created_at: '2026-12-10T10:00:01Z' }]);
  if (method === 'GET' && path.startsWith('/issues/85/sub_issues')) return json([]);
  if (method === 'GET' && path.startsWith('/issues?state=open&labels=agent-pr')) return json([]);
  if (method !== 'GET') return json({});
  return json({ message: 'not in the fake: ' + method + ' ' + path }, 404);
};
`;

function runDispatch(sender: string, payload: object, author = PM, comments: object[] = []) {
  const dir = mkdtempSync(join(tmpdir(), 'dispatch-sender-'));
  try {
    const fake = join(dir, 'fake.mjs');
    const log = join(dir, 'calls.jsonl');
    const event = join(dir, 'event.json');
    const summary = join(dir, 'summary.md');
    writeFileSync(fake, FAKE);
    writeFileSync(log, '');
    writeFileSync(summary, '');
    writeFileSync(event, JSON.stringify({ client_payload: payload, sender: { login: sender } }));
    const res = spawnSync(process.execPath, ['--import', pathToFileURL(fake).href, '.github/agents/dispatch.ts'], {
      encoding: 'utf8',
      env: { ...process.env, STEP: 'event', DRY_RUN: '', GITHUB_TOKEN: 'fake', GITHUB_REPOSITORY: 'owner/repo', GITHUB_EVENT_PATH: event, GITHUB_STEP_SUMMARY: summary, FAKE_LOG: log, FAKE_AUTHOR: author, FAKE_COMMENTS: JSON.stringify(comments) },
    });
    const calls = readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l) as { method: string; path: string });
    return { status: res.status, out: res.stdout + res.stderr, summary: readFileSync(summary, 'utf8'), writes: calls.filter((c) => c.method !== 'GET').map((c) => `${c.method} ${c.path}`) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test.describe('dispatch.ts on a stand-in GitHub', () => {
  test("a dispatch from chesamel-bot claiming actor JagpalSinghKooner with kind restart is refused, loudly, doing nothing", () => {
    const r = runDispatch(BOT, { kind: 'restart', ticket: 85, actor: PM, message: COMMENT_URL });
    expect(r.status, r.out).toBe(1);
    expect(r.writes).toEqual([]);
    expect(r.out).toContain('::error::Refused (#1163)');
    expect(r.summary).toContain('Refused (#1163): restart sent by chesamel-bot[bot], payload actor "JagpalSinghKooner"');
  });

  test("the Project Manager's real comment, relayed by the forwarder, still restarts the ticket", () => {
    const r = runDispatch(ACTIONS_BOT, { kind: 'restart', ticket: 85, actor: PM, message: COMMENT_URL });
    expect(r.status, r.out).toBe(0);
    expect(r.writes).toEqual(['DELETE /issues/85/labels/needs-info']);
    expect(r.summary).toContain('Restart #85: removed needs-info');
  });

  test("a relayed restart whose comment isn't the Project Manager's is refused", () => {
    const r = runDispatch(ACTIONS_BOT, { kind: 'restart', ticket: 85, actor: PM, message: COMMENT_URL }, BOT);
    expect(r.status, r.out).toBe(1);
    expect(r.writes).toEqual([]);
  });

  // #1240: chesamel-bot's #web-pm kinds, on the stand-in.
  const RECORDS = 'chesamel-records[bot]';
  const at = (login: string, body: string, created_at: string) => ({ user: { login }, body, created_at });
  const reply = pmReplyComment('Jagpal', 'Use the blue one', true);
  const resume = pmPressRecord({ press: 'resume', issue: 7, name: 'Jagpal' });
  const restartPayload = { kind: 'slack-pm-restart', ticket: 85, actor: BOT, message: '#85: the Project Manager answered in #web-pm (#865)' };
  const resumePayload = { kind: 'resume', ticket: null, actor: BOT, message: webPmResumeMessage([7]) };

  test('#1240: slack-pm-restart with no chesamel-records reply on the ticket is refused loudly, doing nothing', () => {
    for (const comments of [[], [at(BOT, reply, '2026-12-10T10:00:00Z')]]) {
      const r = runDispatch(BOT, restartPayload, PM, comments);
      expect(r.status, r.out).toBe(1);
      expect(r.writes).toEqual([]);
      expect(r.summary).toContain('Refused (#1163): slack-pm-restart sent by chesamel-bot[bot]');
      expect(r.summary).toContain('no chesamel-records[bot] record');
    }
  });

  test("#1240: slack-pm-restart with chesamel-records' reply newer than the stop restarts the ticket", () => {
    const r = runDispatch(BOT, restartPayload, PM, [at(RECORDS, reply, '2026-12-10T10:00:00Z')]);
    expect(r.status, r.out).toBe(0);
    expect(r.writes).toEqual(['DELETE /issues/85/labels/needs-info']);
  });

  test('#1240: a #web-pm resume with no chesamel-records resume record is refused loudly and lifts nothing', () => {
    for (const comments of [[], [at(BOT, resume, '2026-12-10T10:00:00Z')], [at(RECORDS, resume, '2026-12-10T07:00:00Z')]]) {
      const r = runDispatch(BOT, resumePayload, PM, comments);
      expect(r.status, r.out).toBe(1);
      expect(r.writes).toEqual([]);
      expect(r.summary).toContain('Refused (#1163): resume sent by chesamel-bot[bot]');
    }
  });

  test("#1240: a #web-pm resume with chesamel-records' record newer than the pause is accepted", () => {
    const r = runDispatch(BOT, resumePayload, PM, [at(RECORDS, resume, '2026-12-10T10:00:00Z')]);
    expect(r.status, r.out).toBe(0);
    expect(r.summary).not.toContain('Refused');
  });

  test('a sender off the list is refused for any kind', () => {
    const r = runDispatch('someone-else', { kind: 'ready', ticket: 85, actor: PM, message: '' });
    expect(r.status, r.out).toBe(1);
    expect(r.writes).toEqual([]);
  });
});

test.describe('the workflow', () => {
  const wf = parse(readFileSync('.github/workflows/dispatcher.yml', 'utf8'));
  const LIST = `contains(fromJSON('["JagpalSinghKooner","chesamel-bot[bot]","github-actions[bot]"]'), github.event.sender.login)`;

  test("no job trusts the payload's actor; after-merge and slack-due check the real sender", () => {
    for (const [name, job] of Object.entries(wf.jobs as Record<string, { if?: string }>)) expect(String(job.if ?? ''), name).not.toContain('client_payload.actor');
    expect(wf.jobs['after-merge'].if).toContain(LIST);
    expect(wf.jobs['slack-due'].if).toBe(LIST);
  });

  test('event and fill run dispatch.ts, which checks the sender', () => {
    for (const name of ['event', 'fill']) expect(JSON.stringify(wf.jobs[name].steps)).toContain('node .github/agents/dispatch.ts');
    const src = readFileSync('.github/agents/dispatch.ts', 'utf8');
    expect(src).toMatch(/const refused = await refusal\(p\);[\s\S]{0,400}process\.exitCode = 1;\s*return;/);
  });
});
