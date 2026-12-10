import { test, expect } from '@playwright/test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { PROJECT_MANAGER } from '../.github/policy/policy.ts';

// #1175 (finding M6 on #1134): a pull request the Project Manager opened
// with someone else's commit or push on it waits in the Policy check like
// any other. GitHub won't let them approve their own pull request, so
// slack-pm-post.ts MODE=pr posts it to #web-pm with its Approve button; a
// wholly-own one (or one whose hands it couldn't read) is still not posted.

const BOT = 'chesamel-bot[bot]';
const SHA = 'c'.repeat(40);

type Route = { match: string; body: unknown; status?: number };

/** slack-pm-post.ts with fetch stubbed: GitHub answers from `routes` (first match by substring; else []), Slack ok. */
function runPost(routes: Route[]) {
  const dir = mkdtempSync(join(tmpdir(), 'slack-pm-own-'));
  try {
    const log = join(dir, 'calls.jsonl');
    const stub = join(dir, 'stub.mjs');
    writeFileSync(
      stub,
      `import { appendFileSync } from 'node:fs';
const routes = ${JSON.stringify(routes)};
globalThis.fetch = async (url, init = {}) => {
  const method = init.method ?? 'GET';
  appendFileSync(${JSON.stringify(log)}, JSON.stringify({ method, url: String(url), body: init.body ? String(init.body) : '' }) + '\\n');
  if (String(url).startsWith('https://slack.com/')) {
    const m = String(url).split('/').pop();
    const body = m === 'conversations.history' ? { ok: true, messages: [] } : { ok: true, ts: '1.2' };
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  }
  const r = routes.find((r) => String(url).includes(r.match));
  if (!r) return new Response(method === 'GET' ? '[]' : '{}', { status: 200, headers: { 'content-type': 'application/json' } });
  return new Response(JSON.stringify(r.body), { status: r.status ?? 200, headers: { 'content-type': 'application/json' } });
};
`,
    );
    const res = spawnSync(process.execPath, ['--import', stub, resolve('.github/agents/slack-pm-post.ts')], {
      env: { PATH: process.env.PATH, GITHUB_REPOSITORY: 'o/r', GITHUB_TOKEN: 'bot', SLACK_BOT_TOKEN: 'xoxb', MODE: 'pr', PR: '88', SHA },
      encoding: 'utf8',
    });
    let calls: { method: string; url: string; body: string }[] = [];
    try {
      calls = readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
    } catch {}
    return { status: res.status, out: `${res.stdout}${res.stderr}`, posts: calls.filter((c) => c.url.endsWith('chat.postMessage')).map((c) => JSON.parse(c.body)) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const routes = (o: { commitAuthors: string[]; pushers: string[] | null }): Route[] => [
  { match: `/commits/${SHA}/check-runs`, body: { check_runs: [{ name: 'Agent review', conclusion: 'success', app: { slug: 'chesamel-bot' } }] } },
  { match: '/pulls/88/files', body: [{ filename: 'public/_redirects', status: 'modified' }] },
  { match: '/pulls/88/reviews', body: [] },
  { match: '/pulls/88/commits', body: o.commitAuthors.map((login) => ({ author: { login } })) },
  { match: '/activity', ...(o.pushers ? { body: o.pushers.map((login, i) => ({ after: i === 0 ? SHA : `p${i}`, actor: { login } })) } : { body: { message: 'no' }, status: 403 }) },
  {
    match: '/pulls/88',
    body: { title: 'Redirects', state: 'open', body: null, user: { login: PROJECT_MANAGER }, commits: o.commitAuthors.length, head: { sha: SHA, ref: '88-redirects', repo: { full_name: 'o/r' } } },
  },
];

test.describe("#web-pm gets the Project Manager's pull request when another hand is on it (#1175)", () => {
  test('a chesamel-bot commit: posted with Approve on the head', () => {
    const r = runPost(routes({ commitAuthors: [PROJECT_MANAGER, BOT], pushers: [PROJECT_MANAGER] }));
    expect(r.status, r.out).toBe(0);
    expect(r.posts).toHaveLength(1);
    expect(r.posts[0].metadata.event_payload).toEqual({ kind: 'pr-waiting', number: 88, pr: true, sha: SHA });
    expect(r.out).toContain(`${BOT}'s hand is on it too`);
  });

  test('a push by chesamel-bot: posted too', () => {
    expect(runPost(routes({ commitAuthors: [PROJECT_MANAGER], pushers: [BOT, PROJECT_MANAGER] })).posts).toHaveLength(1);
  });

  test('wholly theirs, or pushes unreadable with every commit theirs: nothing posted, as before', () => {
    const own = runPost(routes({ commitAuthors: [PROJECT_MANAGER], pushers: [PROJECT_MANAGER] }));
    expect(own.status, own.out).toBe(0);
    expect(own.posts).toHaveLength(0);
    expect(own.out).toContain("the Project Manager's own: nothing posted");
    expect(runPost(routes({ commitAuthors: [PROJECT_MANAGER], pushers: null })).posts).toHaveLength(0);
  });
});
