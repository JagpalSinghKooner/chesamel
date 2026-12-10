import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PROJECT_MANAGER, evaluate, pmOwns, type PolicyInput } from '../.github/policy/policy.ts';
import { ACTIVITY_PAGE, otherHand, ownsAll, pushersOf, readOwnership, type Ownership } from '../.github/policy/own.ts';

// #1175 (ADR-0019, finding M6 on #1134): the Project Manager's own pull
// request skips the Policy check's waits only when every commit since the
// base was authored by them and every push to its branch was theirs.
// Otherwise it is judged like any other. AI attribution applies as today.

const PM = PROJECT_MANAGER;
const BOT = 'chesamel-bot[bot]';
const HEAD = 'h'.repeat(40);

const theirs: Ownership = { commitAuthors: [PM, PM], commitCount: 2, pushers: [PM, PM] };
const withBotCommit: Ownership = { commitAuthors: [PM, BOT], commitCount: 2, pushers: [PM, PM] };
const withBotPush: Ownership = { commitAuthors: [PM], commitCount: 1, pushers: [PM, BOT] };

const pr = (over: Partial<PolicyInput> = {}): PolicyInput => ({
  author: PM,
  headSha: HEAD,
  body: 'Ticket: #1175',
  commitMessages: ['Something (#1175)'],
  files: [{ filename: 'AGENTS.md', status: 'modified' }],
  reviews: [],
  isChangeRequest: false,
  ...over,
});

test.describe('only a wholly-own pull request skips the waits (#1175)', () => {
  test('a Project Manager pull request with a chesamel-bot commit waits', () => {
    const result = evaluate(pr({ ownership: withBotCommit }));
    expect(result.conclusion).toBe('failure');
    expect(result.failures.map((f) => f.rule)).toEqual(['risky-path']);
    expect(result.approved).toBe(false);
    expect(result.approvalOnly).toBe(true);
  });

  test('one whose every commit and push is theirs passes, as before', () => {
    expect(evaluate(pr({ ownership: theirs })).conclusion).toBe('success');
  });

  test("a push by anyone else makes it wait, though every commit's author is them", () => {
    expect(evaluate(pr({ ownership: withBotPush })).failures.map((f) => f.rule)).toEqual(['risky-path']);
  });

  test('pushes that could not be read, or commits not all read, count as not theirs', () => {
    expect(evaluate(pr({ ownership: { ...theirs, pushers: null } })).conclusion).toBe('failure');
    expect(evaluate(pr({ ownership: { ...theirs, commitCount: 3 } })).conclusion).toBe('failure');
    expect(evaluate(pr({ ownership: { commitAuthors: [PM, null], commitCount: 2, pushers: [PM] } })).conclusion).toBe('failure');
    expect(evaluate(pr({ ownership: null })).conclusion).toBe('failure');
  });

  test('their approval on the head still clears it, and a green Agent review clears what is off their list', () => {
    const approval = [{ user: PM, state: 'APPROVED', commit_id: HEAD, submitted_at: '2026-12-10T10:00:00Z' }];
    expect(evaluate(pr({ ownership: withBotCommit, reviews: approval })).conclusion).toBe('success');
    const glossary = pr({ ownership: withBotCommit, files: [{ filename: 'GLOSSARY.md', status: 'modified' }] });
    expect(evaluate(glossary).failures.map((f) => f.rule)).toEqual(['awaits-review']);
    expect(evaluate({ ...glossary, agentReviewGreen: true }).conclusion).toBe('success');
  });

  test('production-red, pause, Role scope, an undo and the Slack chain hold it too', () => {
    const plain = { files: [{ filename: 'src/pages/index.astro', status: 'modified' as const }] };
    expect(evaluate(pr({ ...plain, ownership: theirs, productionRed: 301 })).conclusion).toBe('success');
    expect(evaluate(pr({ ...plain, ownership: withBotCommit, productionRed: 301 })).failures.map((f) => f.rule)).toEqual(['production-red']);
    expect(evaluate(pr({ ...plain, ownership: theirs, paused: 7 })).conclusion).toBe('success');
    expect(evaluate(pr({ ...plain, ownership: withBotCommit, paused: 7 })).failures.map((f) => f.rule)).toEqual(['paused']);
    expect(evaluate(pr({ ...plain, ownership: withBotCommit, slackUndo: { pr: 77, approvedBy: null } })).failures.map((f) => f.rule)).toEqual(['slack-pm-approval']);
    expect(evaluate(pr({ ...plain, ownership: withBotCommit, slackChain: { request: 40, problem: 'it was cancelled' } })).failures.map((f) => f.rule)).toEqual(['slack-chain']);
    const scope = { scopes: JSON.parse(readFileSync('site-agents/scopes.json', 'utf8')), ticket: 1175, role: 'content-writer', contents: {} };
    expect(evaluate(pr({ ...plain, files: [{ filename: 'src/lib/seo.ts', status: 'modified' }], ownership: theirs, scope })).conclusion).toBe('success');
    expect(evaluate(pr({ ...plain, files: [{ filename: 'src/lib/seo.ts', status: 'modified' }], ownership: withBotCommit, scope })).failures.map((f) => f.rule)).toEqual(['role-scope']);
  });

  test('AI attribution fails their own pull request as today', () => {
    expect(evaluate(pr({ ownership: theirs, commitMessages: ['x\n\nCo-Authored-By: Claude <noreply@anthropic.com>'] })).failures.map((f) => f.rule)).toEqual(['ai-attribution']);
  });

  test("pmOwns: never anyone else's pull request, whatever its commits", () => {
    expect(pmOwns({ author: BOT, ownership: theirs })).toBe(false);
    expect(pmOwns({ author: PM, ownership: theirs })).toBe(true);
    expect(pmOwns({ author: PM, ownership: withBotCommit })).toBe(false);
    expect(pmOwns({ author: PM, ownership: null })).toBe(false);
  });
});

test.describe('own.ts reads who wrote and pushed it (#1175)', () => {
  const act = (after: string, login: string) => ({ after, actor: { login } });

  test("pushersOf: every actor, or null when the list can't be trusted", () => {
    expect(pushersOf([act(HEAD, PM), act('a1', PM)], HEAD)).toEqual([PM, PM]);
    expect(pushersOf([act(HEAD, PM), act('a1', BOT)], HEAD)).toEqual([PM, BOT]);
    // The push that made the head isn't there: stale, or not this repository's branch.
    expect(pushersOf([act('a1', PM)], HEAD)).toBeNull();
    expect(pushersOf([], HEAD)).toBeNull();
    // A full page may not be all of it.
    expect(pushersOf(Array.from({ length: ACTIVITY_PAGE }, () => act(HEAD, PM)), HEAD)).toBeNull();
    expect(pushersOf([{ after: HEAD, actor: null }], HEAD)).toEqual(['']);
  });

  test('ownsAll and otherHand', () => {
    expect(ownsAll(theirs)).toBe(true);
    expect(ownsAll(withBotCommit)).toBe(false);
    expect(ownsAll(withBotPush)).toBe(false);
    expect(ownsAll({ commitAuthors: [], commitCount: 0, pushers: [PM] })).toBe(false);
    expect(otherHand(theirs)).toBeNull();
    expect(otherHand(withBotCommit)).toBe(BOT);
    expect(otherHand(withBotPush)).toBe(BOT);
    expect(otherHand({ commitAuthors: [PM], commitCount: 1, pushers: null })).toBeNull();
    expect(otherHand({ commitAuthors: [null], commitCount: 1, pushers: null })).toBe('a commit with no GitHub account');
  });

  test("readOwnership reads one page of the branch's activity, only for the Project Manager's own, never a fork's", async () => {
    const paths: string[] = [];
    const get = async <T,>(path: string) => {
      paths.push(path);
      return [act(HEAD, PM)] as T;
    };
    const pull = (login: string, full_name = 'o/r') => ({ user: { login }, commits: 1, head: { sha: HEAD, ref: '1175-x', repo: { full_name } } });
    const commits = [{ author: { login: PM } }];
    expect(await readOwnership('o/r', pull(BOT), commits, get)).toBeNull();
    expect(paths).toEqual([]);
    expect(await readOwnership('o/r', pull(PM), commits, get)).toEqual({ commitAuthors: [PM], commitCount: 1, pushers: [PM] });
    expect(paths).toEqual([`/repos/o/r/activity?ref=${encodeURIComponent('refs/heads/1175-x')}&per_page=${ACTIVITY_PAGE}`]);
    expect(await readOwnership('o/r', pull(PM, 'someone/fork'), commits, get)).toEqual({ commitAuthors: [PM], commitCount: 1, pushers: null });
    expect(paths).toHaveLength(1);
    // A commit by anyone else already makes it not theirs: the pushes aren't read.
    expect(await readOwnership('o/r', pull(PM), [{ author: { login: BOT } }], get)).toEqual({ commitAuthors: [BOT], commitCount: 1, pushers: null });
    expect(await readOwnership('o/r', { ...pull(PM), commits: 2 }, commits, get)).toEqual({ commitAuthors: [PM], commitCount: 2, pushers: null });
    expect(paths).toHaveLength(1);
    const failing = async <T,>(): Promise<T> => {
      throw new Error('GET /activity: 403');
    };
    expect((await readOwnership('o/r', pull(PM), commits, failing))?.pushers).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// run.ts against a stand-in GitHub (DRY_RUN prints the result).

interface Route {
  match: string;
  method?: string;
  status?: number;
  body?: unknown;
}

function runPolicy(routes: Route[]) {
  const dir = mkdtempSync(join(tmpdir(), 'policy-pm-own-'));
  try {
    const log = join(dir, 'calls.log');
    writeFileSync(log, '');
    const stub = join(dir, 'stub.mjs');
    writeFileSync(
      stub,
      `import { appendFileSync } from 'node:fs';
const routes = ${JSON.stringify(routes)};
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url);
  const method = init.method ?? 'GET';
  const path = url.pathname.replace('/repos/owner/repo', '');
  appendFileSync(${JSON.stringify(log)}, method + ' ' + path + url.search + '\\n');
  const r = routes.find((r) => (r.method ?? 'GET') === method && (path + url.search).startsWith(r.match)) ?? { body: method === 'GET' ? [] : {} };
  const status = r.status ?? 200;
  const text = typeof r.body === 'string' ? r.body : JSON.stringify(r.body ?? {});
  const type = typeof r.body === 'string' && status === 200 ? 'application/vnd.github.raw+json' : 'application/json';
  return new Response(text, { status, headers: { 'content-type': type } });
};
`,
    );
    const res = spawnSync(process.execPath, ['--import', pathToFileURL(stub).href, resolve('.github/policy/run.ts')], {
      env: { PATH: process.env.PATH ?? '', GITHUB_REPOSITORY: 'owner/repo', GITHUB_TOKEN: 'x', PR_NUMBER: '12', DRY_RUN: '1' },
      encoding: 'utf8',
    });
    return { status: res.status, out: `${res.stdout}${res.stderr}`, calls: readFileSync(log, 'utf8').trim().split('\n').filter(Boolean) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const scopes = readFileSync('site-agents/scopes.json', 'utf8');
const routes = (o: { commitAuthors: string[]; pushers: string[]; author?: string }): Route[] => [
  { match: '/pulls/12/files', body: [{ filename: 'AGENTS.md', status: 'modified' }] },
  { match: '/pulls/12/commits', body: o.commitAuthors.map((login) => ({ commit: { message: 'Rules (#12)' }, author: { login } })) },
  { match: '/pulls/12/reviews', body: [] },
  {
    match: '/pulls/12',
    body: { head: { sha: HEAD, ref: '12-rules', repo: { full_name: 'owner/repo' } }, base: { sha: 'b', ref: 'main' }, user: { login: o.author ?? PM }, body: 'Ticket: #12', commits: o.commitAuthors.length },
  },
  { match: '/activity', body: o.pushers.map((login, i) => ({ after: i === 0 ? HEAD : `p${i}`, actor: { login } })) },
  { match: '/contents/site-agents/scopes.json', body: scopes },
  { match: '/issues/12/comments', body: [] },
  { match: '/issues/12', body: { labels: [{ name: 'role:harness-developer' }] } },
];

test.describe('run.ts judges the Project Manager pull request by its hands (#1175)', () => {
  test('a Project Manager pull request with a chesamel-bot commit waits', () => {
    const r = runPolicy(routes({ commitAuthors: [PM, BOT], pushers: [PM] }));
    expect(r.status, r.out).toBe(0);
    expect(r.out).toMatch(/^failure: /m);
    expect(r.out).toContain('AGENTS.md');
    // The commits already say so: no call spent on the pushes.
    expect(r.calls.some((c) => c.includes('/activity'))).toBe(false);
  });

  test('one pushed by chesamel-bot waits too, read from one page of the branch activity', () => {
    const r = runPolicy(routes({ commitAuthors: [PM], pushers: [BOT, PM] }));
    expect(r.out).toMatch(/^failure: /m);
    expect(r.calls.filter((c) => c.startsWith('GET /activity?ref=refs%2Fheads%2F12-rules&per_page=100'))).toHaveLength(1);
  });

  test('a wholly-own one passes, as before', () => {
    const r = runPolicy(routes({ commitAuthors: [PM, PM], pushers: [PM, PM] }));
    expect(r.status, r.out).toBe(0);
    expect(r.out).toMatch(/^success: /m);
  });

  test("anyone else's pull request reads no activity", () => {
    const r = runPolicy(routes({ author: BOT, commitAuthors: [BOT], pushers: [BOT] }));
    expect(r.calls.some((c) => c.includes('/activity'))).toBe(false);
  });
});
