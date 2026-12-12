import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { mergedTicketsOf } from '../.github/agents/watch-rules';

// #1056: the Coordinator's watch closes a merged pull request's ticket left
// open, and now also each ticket its `Also:` line names (#1029's
// alsoTicketsOf()), with #1174's checks: an open Role ticket under the same
// parent as the Ticket: one, carrying no refused label. A ticket an open agent
// pull request names on its Also: line stays open.

const AGENT_PR = [{ name: 'agent-pr' }];

test.describe('mergedTicketsOf', () => {
  test('the Ticket: one first, then each Also: one carrying it as via', () => {
    expect(mergedTicketsOf({ body: 'Ticket: #60\nAlso: #65, #66\n\n## Handoff\n\nx', head: { ref: '60-x' }, labels: AGENT_PR })).toEqual([
      { ticket: 60 },
      { ticket: 65, via: 60 },
      { ticket: 66, via: 60 },
    ]);
  });

  test('no Also: line names only the Ticket: one', () => {
    expect(mergedTicketsOf({ body: 'Ticket: #60', head: { ref: 'tidy' }, labels: [] })).toEqual([{ ticket: 60 }]);
    expect(mergedTicketsOf({ body: 'No line here', head: { ref: '60-x' }, labels: AGENT_PR })).toEqual([{ ticket: 60 }]);
  });

  test('a pull request naming no ticket names no Also: one either', () => {
    expect(mergedTicketsOf({ body: 'Tidy up.\nAlso: #65', head: { ref: '60-x' }, labels: [] })).toEqual([]);
    expect(mergedTicketsOf({ body: null, head: { ref: 'tidy' } })).toEqual([]);
  });

  test('an Also: under a heading, away from the Ticket: line, is never read', () => {
    expect(mergedTicketsOf({ body: 'Ticket: #60\n\n## Follow-ups\n\nAlso: #65', head: { ref: '60-x' }, labels: AGENT_PR })).toEqual([{ ticket: 60 }]);
  });
});

test.describe('watch-apply, on a fake GitHub', () => {
  // #60 (the Ticket: one) and #65 (on the merged pull request #70's Also: line) are open.
  // FAKE_65 overrides #65's fields, FAKE_PARENT65 its parent, FAKE_OPEN the open agent pull request's body.
  const FAKE_GH = `
import { appendFileSync } from 'node:fs';
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const ago = (h) => new Date(Date.now() - h * 3600000).toISOString();
const t60 = { number: 60, title: 'Merged', state: 'open', created_at: ago(30), user: { login: 'chesamel-bot[bot]' }, body: '- [x] Done', labels: [{ name: 'role:developer' }] };
const t65 = { number: 65, title: 'Also merged', state: 'open', created_at: ago(30), user: { login: 'chesamel-bot[bot]' }, body: '- [x] Done', labels: [{ name: 'role:developer' }], ...JSON.parse(process.env.FAKE_65 || '{}') };
const pull = { number: 70, merged_at: ago(5), user: { login: 'chesamel-bot[bot]' }, body: process.env.FAKE_BODY, head: { ref: '60-x' }, labels: [{ name: 'agent-pr' }] };
const open = process.env.FAKE_OPEN ? { number: 80, merged_at: null, user: { login: 'chesamel-bot[bot]' }, body: process.env.FAKE_OPEN, head: { ref: '61-y' }, labels: [{ name: 'agent-pr' }] } : null;
const parents = { 60: 1, 65: process.env.FAKE_PARENT65 === 'none' ? null : Number(process.env.FAKE_PARENT65 || 1) };
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(String(input));
  const method = init.method ?? 'GET';
  const path = url.pathname.replace(/^\\/repos\\/owner\\/repo/, '') + url.search;
  appendFileSync(process.env.FAKE_LOG, JSON.stringify({ method, path, body: init.body ?? null }) + '\\n');
  if (method !== 'GET') return json({});
  if (/^\\/actions\\/workflows\\//.test(path)) return json({ workflow_runs: [] });
  if (path.startsWith('/issues?state=open&labels=agent-pr')) return json(open ? [{ number: 80, pull_request: {} }] : []);
  if (path.startsWith('/issues?state=open&labels=')) return json([]);
  if (path.startsWith('/issues?state=open')) return json([t60, t65]);
  if (path.startsWith('/pulls?state=closed')) return json([pull]);
  if (path === '/pulls/80' && open) return json(open);
  const parent = path.match(/^\\/issues\\/(\\d+)\\/parent$/);
  if (parent) return parents[parent[1]] ? json({ number: parents[parent[1]] }) : json({ message: 'Not Found' }, 404);
  if (/^\\/issues\\/\\d+\\/(events|comments|sub_issues)/.test(path)) return json([]);
  if (path.startsWith('/search/issues')) return json({ items: [] });
  if (path === '/issues/65') return json(t65);
  if (path === '/issues/60') return json(t60);
  if (path === '/issues/1') return json({ number: 1, state: 'open', labels: [], body: '' });
  return json({ message: 'not in the fake: ' + method + ' ' + path }, 404);
};
`;

  const closed = (env: Record<string, string>) => {
    const dir = mkdtempSync(join(tmpdir(), 'watch-1056-'));
    try {
      const fake = join(dir, 'fake.mjs');
      const log = join(dir, 'calls.jsonl');
      const answer = join(dir, 'answer.json');
      writeFileSync(fake, FAKE_GH);
      writeFileSync(log, '');
      writeFileSync(answer, JSON.stringify({ action: 'watch', summary: 'Nothing else.', tickets: [], watch: { duplicates: [], priorities: [], gates: [] } }));
      execFileSync(process.execPath, ['--import', pathToFileURL(fake).href, '.github/agents/watch-apply.ts'], {
        encoding: 'utf8',
        env: { ...process.env, GITHUB_TOKEN: 'fake', JOB_TOKEN: 'fake', GITHUB_REPOSITORY: 'owner/repo', GITHUB_STEP_SUMMARY: '', GITHUB_OUTPUT: join(dir, 'output'), FAKE_LOG: log, RESULT: 'success', OUTPUT_FILE: answer, RUN_URL: 'run', ...env },
      });
      return readFileSync(log, 'utf8')
        .trim()
        .split('\n')
        .map((l) => JSON.parse(l) as { method: string; path: string; body: string | null })
        .filter((c) => c.method === 'PATCH' && /^\/issues\/\d+$/.test(c.path) && JSON.parse(c.body!).state === 'closed')
        .map((c) => Number(c.path.split('/')[2]));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };

  const BODY = 'Ticket: #60\nAlso: #65\n\n## Handoff\n\nx';

  test('a ticket the merged pull request names on its Also: line closes with its Ticket: one', () => {
    expect(closed({ FAKE_BODY: BODY })).toEqual(expect.arrayContaining([60, 65]));
  });

  test('without an Also: line only the Ticket: one closes', () => {
    expect(closed({ FAKE_BODY: 'Ticket: #60' })).not.toContain(65);
  });

  test('an Also: ticket under another parent stays open (#1174)', () => {
    expect(closed({ FAKE_BODY: BODY, FAKE_PARENT65: '2' })).not.toContain(65);
    expect(closed({ FAKE_BODY: BODY, FAKE_PARENT65: 'none' })).not.toContain(65);
  });

  test('an Also: ticket without one role: label, or with a refused label, stays open (#1174)', () => {
    expect(closed({ FAKE_BODY: BODY, FAKE_65: JSON.stringify({ labels: [] }) })).not.toContain(65);
    expect(closed({ FAKE_BODY: BODY, FAKE_65: JSON.stringify({ labels: [{ name: 'role:developer' }, { name: 'paused' }] }) })).not.toContain(65);
  });

  test('an Also: ticket an open agent pull request still names stays open', () => {
    expect(closed({ FAKE_BODY: BODY, FAKE_OPEN: 'Ticket: #61\nAlso: #65' })).not.toContain(65);
  });
});
