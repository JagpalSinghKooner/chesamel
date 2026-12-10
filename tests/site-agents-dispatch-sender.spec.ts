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
  proofNeeded,
  resumeMessage,
  resumeProblem,
  senderProblem,
  unlabelMessage,
  unlabelProblem,
} from '../.github/agents/dispatch-sender.ts';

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

  test('restart and a GitHub-side resume need proof; chesamel-bot’s #web-pm resume and other kinds don’t', () => {
    expect(proofNeeded({ kind: 'restart', ticket: 85, message: COMMENT_URL }, ACTIONS_BOT)).toEqual({ read: 'comment', ticket: 85, comment: 1 });
    expect(proofNeeded({ kind: 'restart', ticket: 85, message: unlabelMessage(85) }, ACTIONS_BOT)).toEqual({ read: 'unlabel', ticket: 85 });
    expect(proofNeeded({ kind: 'restart', ticket: 86, message: COMMENT_URL }, ACTIONS_BOT).read).toBe('impossible');
    expect(proofNeeded({ kind: 'restart', ticket: 85, message: 'Try again' }, PM).read).toBe('impossible');
    expect(proofNeeded({ kind: 'resume', ticket: null, message: resumeMessage(7) }, ACTIONS_BOT)).toEqual({ read: 'resume', issue: 7 });
    expect(proofNeeded({ kind: 'resume', ticket: null, message: 'anything' }, ACTIONS_BOT).read).toBe('impossible');
    expect(proofNeeded({ kind: 'resume', ticket: null, message: '#7 closed from #web-pm (#1047)' }, BOT)).toEqual({ read: 'none' });
    expect(proofNeeded({ kind: 'ready', ticket: 85, message: '' }, ACTIONS_BOT)).toEqual({ read: 'none' });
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
  if (method === 'GET' && path.startsWith('/issues?state=open&labels=paused')) return json([]);
  if (method === 'GET' && path === '/issues/85') return json(ticket);
  if (method === 'GET' && path.startsWith('/issues/85/sub_issues')) return json([]);
  if (method === 'GET' && path.startsWith('/issues?state=open&labels=agent-pr')) return json([]);
  if (method !== 'GET') return json({});
  return json({ message: 'not in the fake: ' + method + ' ' + path }, 404);
};
`;

function runDispatch(sender: string, payload: object, author = PM) {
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
      env: { ...process.env, STEP: 'event', DRY_RUN: '', GITHUB_TOKEN: 'fake', GITHUB_REPOSITORY: 'owner/repo', GITHUB_EVENT_PATH: event, GITHUB_STEP_SUMMARY: summary, FAKE_LOG: log, FAKE_AUTHOR: author },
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
