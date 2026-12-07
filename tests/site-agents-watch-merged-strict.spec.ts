import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { mergedTicketOf } from '../.github/agents/watch-rules';

// #681: the Coordinator's watch closes a merged ticket only when the pull
// request is labelled agent-pr or its body carries a `Ticket: #<n>` line; a
// `<n>-` branch name alone never closes a ticket.

const AGENT_PR = [{ name: 'agent-pr' }];

test.describe('mergedTicketOf', () => {
  test('an agent-pr pull request names its ticket, by its Ticket line or else its branch', () => {
    expect(mergedTicketOf({ body: 'Ticket: #60', head: { ref: '61-x' }, labels: AGENT_PR })).toBe(60);
    expect(mergedTicketOf({ body: 'No line here', head: { ref: '60-x' }, labels: AGENT_PR })).toBe(60);
  });

  test('a Ticket line names its ticket without the agent-pr label', () => {
    expect(mergedTicketOf({ body: 'Fixes things.\n\nTicket: #60\n', head: { ref: 'some-branch' }, labels: [] })).toBe(60);
    expect(mergedTicketOf({ body: 'Ticket: #60', head: { ref: '60-x' } })).toBe(60);
  });

  test('a branch name alone names no ticket', () => {
    expect(mergedTicketOf({ body: 'Tidy up.', head: { ref: '60-x' }, labels: [{ name: 'docs' }] })).toBeNull();
    expect(mergedTicketOf({ body: null, head: { ref: '60-x' } })).toBeNull();
  });

  test('neither names no ticket', () => {
    expect(mergedTicketOf({ body: 'Tidy up, see #60.', head: { ref: 'tidy' }, labels: [] })).toBeNull();
    expect(mergedTicketOf({ body: null, head: { ref: 'tidy' } })).toBeNull();
  });
});

test.describe('watch-apply, on a fake GitHub', () => {
  // #60 is open with every criterion ticked; the closed pull request #70 merged, shaped by FAKE_PULL.
  const FAKE_GH = `
import { appendFileSync } from 'node:fs';
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const ago = (h) => new Date(Date.now() - h * 3600000).toISOString();
const t60 = { number: 60, title: 'Merged', state: 'open', created_at: ago(30), user: { login: 'chesamel-bot[bot]' }, body: '- [x] Done', labels: [{ name: 'role:developer' }] };
const pull = { number: 70, merged_at: ago(5), user: { login: 'chesamel-bot[bot]' }, ...JSON.parse(process.env.FAKE_PULL) };
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(String(input));
  const method = init.method ?? 'GET';
  const path = url.pathname.replace(/^\\/repos\\/owner\\/repo/, '') + url.search;
  appendFileSync(process.env.FAKE_LOG, JSON.stringify({ method, path, body: init.body ?? null }) + '\\n');
  if (method !== 'GET') return json({});
  if (/^\\/actions\\/workflows\\//.test(path)) return json({ workflow_runs: [] });
  if (path.startsWith('/issues?state=open&labels=')) return json([]);
  if (path.startsWith('/issues?state=open')) return json([t60]);
  if (path.startsWith('/pulls?state=closed')) return json([pull]);
  if (/^\\/issues\\/\\d+\\/(events|comments|sub_issues)/.test(path)) return json([]);
  if (path.startsWith('/search/issues')) return json({ items: [] });
  return json({ message: 'not in the fake: ' + method + ' ' + path }, 404);
};
`;

  const closes = (pull: Record<string, unknown>) => {
    const dir = mkdtempSync(join(tmpdir(), 'watch-681-'));
    try {
      const fake = join(dir, 'fake.mjs');
      const log = join(dir, 'calls.jsonl');
      const answer = join(dir, 'answer.json');
      writeFileSync(fake, FAKE_GH);
      writeFileSync(log, '');
      writeFileSync(answer, JSON.stringify({ action: 'watch', summary: 'Nothing else.', tickets: [], watch: { duplicates: [], priorities: [], gates: [] } }));
      execFileSync(process.execPath, ['--import', pathToFileURL(fake).href, '.github/agents/watch-apply.ts'], {
        encoding: 'utf8',
        env: { ...process.env, GITHUB_TOKEN: 'fake', JOB_TOKEN: 'fake', GITHUB_REPOSITORY: 'owner/repo', GITHUB_STEP_SUMMARY: '', FAKE_LOG: log, FAKE_PULL: JSON.stringify(pull), RESULT: 'success', OUTPUT_FILE: answer, RUN_URL: 'run' },
      });
      return readFileSync(log, 'utf8')
        .trim()
        .split('\n')
        .map((l) => JSON.parse(l) as { method: string; path: string; body: string | null })
        .some((c) => c.method === 'PATCH' && c.path === '/issues/60' && JSON.parse(c.body!).state === 'closed');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };

  test('an agent-pr pull request with only a branch name closes its ticket', () => {
    expect(closes({ body: 'No line here', head: { ref: '60-x' }, labels: AGENT_PR })).toBe(true);
  });

  test('a Ticket line closes its ticket without the agent-pr label', () => {
    expect(closes({ body: 'Ticket: #60', head: { ref: 'tidy' }, labels: [] })).toBe(true);
  });

  test('a branch name alone leaves the ticket open', () => {
    expect(closes({ body: 'Tidy up.', head: { ref: '60-x' }, labels: [] })).toBe(false);
  });

  test('neither leaves the ticket open', () => {
    expect(closes({ body: 'Tidy up, see #60.', head: { ref: 'tidy' }, labels: [] })).toBe(false);
  });
});
