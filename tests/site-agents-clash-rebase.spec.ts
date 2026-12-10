import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { clashCandidate, clashRebase } from '../.github/agents/clash-rules.ts';

// #1008: on 8 Dec 2026 nearly every merge of a Slack pull request made the
// other open ones clash with `main`. After a merge the dispatcher already
// started the ticket's Role in `rebase` mode on an `agent-pr` pull request
// that conflicts (Q7, Q9). Now every open pull request by chesamel-bot whose
// ticket has one `role:` label gets the same: the local window's parallel
// builds (ADR-0017) included. Merge `main`, never force-push, counted like
// today's rebases (the same `rebase` mode, so mark-rebase.ts marks its head).

const pull = (over: Partial<Parameters<typeof clashCandidate>[0]> = {}) => ({
  number: 990,
  user: { login: 'chesamel-bot[bot]' },
  body: 'Ticket: #933\n\nWhat changed.',
  head: { ref: '933-cancel-started' },
  labels: [] as { name: string }[],
  ...over,
});

test.describe('which open pull requests are looked at', () => {
  test("chesamel-bot's pull request, agent-pr or not", () => {
    expect(clashCandidate(pull())).toBe(true);
    expect(clashCandidate(pull({ labels: [{ name: 'agent-pr' }] }))).toBe(true);
  });

  test("an agent-pr pull request stays in, as before", () => {
    expect(clashCandidate(pull({ user: { login: 'someone' }, labels: [{ name: 'agent-pr' }] }))).toBe(true);
  });

  test("the Project Manager's own pull request and anyone else's are left alone", () => {
    expect(clashCandidate(pull({ user: { login: 'JagpalSinghKooner' } }))).toBe(false);
    expect(clashCandidate(pull({ user: { login: 'someone' } }))).toBe(false);
    expect(clashCandidate(pull({ user: null }))).toBe(false);
  });
});

test.describe("what a conflicting pull request gets", () => {
  test("its ticket's Role in rebase mode, the ticket from `Ticket: #n` or the branch", () => {
    expect(clashRebase(pull(), ['role:harness-developer', 'claimed'])).toEqual({ start: true, ticket: 933, role: 'harness-developer' });
    expect(clashRebase(pull({ body: 'No ticket line' }), ['role:developer'])).toEqual({ start: true, ticket: 933, role: 'developer' });
  });

  test('no ticket: left for the Project Manager', () => {
    const plan = clashRebase(pull({ body: '', head: { ref: 'fix-things' } }), null);
    expect(plan).toMatchObject({ start: false });
    expect(plan.start === false && plan.why).toContain('names no ticket');
  });

  test("a branch that isn't `<ticket>-…`: the Role's run finds its pull request by branch, so it's left", () => {
    const plan = clashRebase(pull({ body: 'Ticket: #933', head: { ref: 'slack-things' } }), ['role:developer']);
    expect(plan).toMatchObject({ start: false });
    expect(plan.start === false && plan.why).toContain('933-');
  });

  test('no role: label, two of them, or a Role that opens no pull requests: left', () => {
    for (const labels of [[], ['role:developer', 'role:harness-developer'], ['role:designer'], ['role:coordinator']]) {
      const plan = clashRebase(pull(), labels);
      expect(plan, labels.join(',')).toMatchObject({ start: false });
      expect(plan.start === false && plan.why).toContain('one `role:` label');
    }
  });
});

// ---------------------------------------------------------------------------
// dispatch.ts end to end, after a merge, on a stand-in GitHub.

const FAKE_FETCH = `
import { appendFileSync } from 'node:fs';
const log = process.env.FAKE_LOG;
const json = (body) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
const bot = { login: 'chesamel-bot[bot]' };
const pulls = [
  { number: 990, user: bot, body: 'Ticket: #933', head: { ref: '933-cancel-started' }, labels: [], mergeable: false, mergeable_state: 'dirty' },
  { number: 991, user: bot, body: 'Ticket: #934', head: { ref: '934-agent' }, labels: [{ name: 'agent-pr' }], mergeable: false, mergeable_state: 'dirty' },
  { number: 992, user: bot, body: 'Ticket: #935', head: { ref: '935-clean' }, labels: [], mergeable: true, mergeable_state: 'clean' },
  { number: 993, user: { login: 'JagpalSinghKooner' }, body: 'Ticket: #936', head: { ref: '936-pm' }, labels: [], mergeable: false, mergeable_state: 'dirty' },
  { number: 994, user: bot, body: 'Ticket: #937', head: { ref: '937-two-roles' }, labels: [], mergeable: false, mergeable_state: 'dirty' },
];
const tickets = {
  933: ['role:harness-developer', 'claimed'],
  934: ['role:developer'],
  935: ['role:developer'],
  936: ['role:developer'],
  937: ['role:developer', 'role:content-writer'],
};
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(String(input));
  const method = init.method ?? 'GET';
  const path = url.pathname.replace(/^\\/repos\\/owner\\/repo/, '') + url.search;
  appendFileSync(log, JSON.stringify({ method, path, body: init.body ?? null }) + '\\n');
  if (path.startsWith('/actions/workflows?')) return json({ workflows: ['role-developer.yml', 'role-harness-developer.yml', 'role-coordinator.yml'].map((f) => ({ path: '.github/workflows/' + f, state: 'active' })) });
  if (path.startsWith('/pulls?state=open')) return json(url.searchParams.get('page') === '1' ? pulls : []);
  if (path.startsWith('/issues?state=open&labels=agent-pr')) return json(url.searchParams.get('page') === '1' ? pulls.filter((p) => p.labels.length).map((p) => ({ ...p, pull_request: {} })) : []);
  const one = path.match(/^\\/pulls\\/(\\d+)$/);
  if (one) return json(pulls.find((p) => p.number === Number(one[1])));
  const issue = path.match(/^\\/issues\\/(\\d+)$/);
  if (issue) return json({ number: Number(issue[1]), state: 'open', user: bot, body: '', labels: (tickets[issue[1]] ?? []).map((name) => ({ name })) });
  return json(method === 'GET' ? [] : {});
};
`;

test('after a merge, each conflicting chesamel-bot pull request with one role: label gets its Role in rebase mode, once', () => {
  const dir = mkdtempSync(join(tmpdir(), 'clash-rebase-'));
  try {
    const fake = join(dir, 'fake-fetch.mjs');
    const log = join(dir, 'calls.jsonl');
    const eventPath = join(dir, 'event.json');
    writeFileSync(fake, FAKE_FETCH);
    writeFileSync(log, '');
    writeFileSync(eventPath, JSON.stringify({ client_payload: { kind: 'merged', ticket: null, actor: 'chesamel-bot[bot]', message: '1' }, sender: { login: 'github-actions[bot]' } }));
    const out = execFileSync(process.execPath, ['--import', pathToFileURL(fake).href, '.github/agents/dispatch.ts'], {
      encoding: 'utf8',
      env: { ...process.env, STEP: 'event', DRY_RUN: '', GITHUB_TOKEN: 'fake', GITHUB_REPOSITORY: 'owner/repo', GITHUB_EVENT_PATH: eventPath, GITHUB_STEP_SUMMARY: '', FAKE_LOG: log },
    });
    const calls = readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as { method: string; path: string; body: string | null });
    const starts = calls
      .filter((c) => c.method === 'POST' && c.path.endsWith('/dispatches'))
      .map((c) => `${c.path.split('/')[3]} ${JSON.stringify(JSON.parse(c.body!).inputs)}`);
    expect(starts).toEqual([
      'role-harness-developer.yml {"ticket":"933","mode":"rebase"}',
      'role-developer.yml {"ticket":"934","mode":"rebase"}',
      'role-coordinator.yml {"mode":"watch"}',
    ]);
    // Nothing else is written: no label, no comment, no push.
    expect(calls.filter((c) => c.method !== 'GET' && !c.path.endsWith('/dispatches'))).toEqual([]);
    // The Project Manager's own pull request is never read for mergeability.
    expect(calls.some((c) => c.path === '/pulls/993')).toBe(false);
    expect(out).toContain('#994 conflicts');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
