import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// #233: the Project Manager restarts a ticket whose agent pull request is
// open. The dispatcher's `This event` job takes `needs-human` off the ticket
// and the pull request, then starts one fix round. A label change on a pull
// request needs `pull-requests: write`; with `read` GitHub answered 403 and
// the run died before the fix round (run 46980765833, #85 and #208).

const workflow = readFileSync('.github/workflows/dispatcher.yml', 'utf8');
/** One job's block, from its key to the next job (or the end). */
const job = (name: string) => {
  const start = workflow.indexOf(`\n  ${name}:\n`);
  const next = workflow.slice(start + 1).search(/\n {2}[a-z-]+:\n/);
  return next < 0 ? workflow.slice(start) : workflow.slice(start, start + 1 + next);
};

test('the job that runs restart() may change a pull request’s labels', () => {
  const event = job('event');
  expect(event).toMatch(/name: This event/);
  expect(event).toMatch(/STEP: event/);
  expect(event).toMatch(/permissions:\n(?: {6}.+\n)*? {6}pull-requests: write\b/);
  // Nothing else changed: the other jobs keep what they had. #1225: the fill
  // only reads an in-flight ticket's pull request, never changes one.
  expect(job('fill')).not.toMatch(/pull-requests: write/);
  expect(job('after-merge')).toMatch(/permission-pull-requests: read/);
});

// A stand-in for GitHub's REST API, loaded before dispatch.ts: it answers the
// reads a restart makes and records every call. Like GitHub, it refuses a
// label change on the pull request unless the token may write pull requests,
// which the test takes from the event job's own permissions.
const FAKE_FETCH = `
import { appendFileSync } from 'node:fs';
const log = process.env.FAKE_LOG;
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(String(input));
  const method = init.method ?? 'GET';
  const path = url.pathname.replace(/^\\/repos\\/owner\\/repo/, '') + url.search;
  appendFileSync(log, JSON.stringify({ method, path, body: init.body ?? null }) + '\\n');
  const ticket = { number: 85, title: 'Theme parity', state: 'open', user: { login: 'JagpalSinghKooner' }, body: '', labels: [{ name: 'role:developer' }, { name: 'needs-human' }] };
  const pr = { number: 208, title: 'Theme parity', state: 'open', user: { login: 'chesamel-bot[bot]' }, body: 'Ticket: #85', labels: [{ name: 'agent-pr' }, { name: 'needs-human' }], pull_request: {} };
  if (method === 'GET' && path === '/actions/workflows?per_page=100') return json({ workflows: [{ path: '.github/workflows/role-developer.yml', state: 'active' }] });
  // #632: no open paused issue, so the restart isn't held.
  if (method === 'GET' && path.startsWith('/issues?state=open&labels=paused')) return json([]);
  // #1163: the Project Manager's comment the restart names, newer than the stop it answers.
  if (method === 'GET' && path === '/issues/comments/1') return json({ user: { login: 'JagpalSinghKooner' }, issue_url: 'https://api.github.com/repos/owner/repo/issues/85', created_at: '2026-12-06T10:00:00Z' });
  if (method === 'GET' && path.startsWith('/issues/85/events')) return json([{ event: 'labeled', label: { name: 'needs-human' }, actor: { login: 'chesamel-bot[bot]' }, created_at: '2026-12-06T09:00:00Z' }]);
  if (method === 'GET' && path === '/issues/85') return json(ticket);
  if (method === 'GET' && path.startsWith('/issues/85/sub_issues')) return json([]);
  if (method === 'GET' && path.startsWith('/issues?state=open&labels=agent-pr')) return json([pr]);
  if (method === 'GET' && path === '/pulls/208') return json({ number: 208, head: { ref: '85-theme-parity' }, body: 'Ticket: #85' });
  if (method === 'GET' && path.startsWith('/actions/workflows/role-developer.yml/runs')) return json({ workflow_runs: [] });
  if (method === 'DELETE' && path === '/issues/208/labels/needs-human' && process.env.FAKE_PR_ACCESS !== 'write') return json({ message: 'Resource not accessible by integration' }, 403);
  if (method === 'DELETE' && /^\\/issues\\/(85|208)\\/labels\\/needs-human$/.test(path)) return json([]);
  if (method === 'POST' && path === '/issues/85/labels') return json([]);
  if (method === 'POST' && path === '/actions/workflows/role-developer.yml/dispatches') return new Response(null, { status: 204 });
  return json({ message: 'not in the fake: ' + method + ' ' + path }, 404);
};
`;

test('a restart with an open agent pull request takes needs-human off both and starts one fix round', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dispatcher-restart-'));
  try {
    const prAccess = job('event').match(/\n {6}pull-requests: (\w+)/)?.[1] ?? 'none';
    const fake = join(dir, 'fake-fetch.mjs');
    const log = join(dir, 'calls.jsonl');
    const eventPath = join(dir, 'event.json');
    writeFileSync(fake, FAKE_FETCH);
    writeFileSync(log, '');
    writeFileSync(eventPath, JSON.stringify({ client_payload: { kind: 'restart', ticket: 85, actor: 'JagpalSinghKooner', message: 'https://github.com/owner/repo/issues/85#issuecomment-1' }, sender: { login: 'github-actions[bot]' } }));
    const out = execFileSync(process.execPath, ['--import', pathToFileURL(fake).href, '.github/agents/dispatch.ts'], {
      encoding: 'utf8',
      env: { ...process.env, STEP: 'event', DRY_RUN: '', GITHUB_TOKEN: 'fake', GITHUB_REPOSITORY: 'owner/repo', GITHUB_EVENT_PATH: eventPath, GITHUB_STEP_SUMMARY: '', FAKE_LOG: log, FAKE_PR_ACCESS: prAccess },
    });
    const calls = readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as { method: string; path: string; body: string | null });
    const writes = calls.filter((c) => c.method !== 'GET').map((c) => `${c.method} ${c.path}`);
    expect(writes).toEqual([
      'DELETE /issues/85/labels/needs-human',
      'DELETE /issues/208/labels/needs-human',
      'POST /issues/85/labels',
      'POST /actions/workflows/role-developer.yml/dispatches',
    ]);
    const dispatches = calls.filter((c) => c.path.endsWith('/dispatches'));
    expect(dispatches).toHaveLength(1);
    expect(JSON.parse(dispatches[0].body!)).toEqual({ ref: 'main', inputs: { ticket: '85', mode: 'fix' } });
    expect(JSON.parse(calls.find((c) => c.path === '/issues/85/labels')!.body!)).toEqual({ labels: ['in-progress'] });
    expect(out).toContain('#85 has pull request #208 open: one more fix round');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
