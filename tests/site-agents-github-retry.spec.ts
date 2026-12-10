import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DELAYS_MS, TRIES, isRead } from '../.github/agents/retry.ts';

// #1254: GitHub's 503 at 11:58 UTC on 10 Dec 2026 stopped the dispatcher's
// "Fill free slots" and the review's "Write the prompt file", which call GitHub
// through github.ts. github.ts now retries a read that GitHub answers 5xx with
// #371's rule (the Policy check's retry.ts, shared byte for byte), and never a
// write. Each script test runs github.ts in its own Node process with fetch()
// stubbed and setTimeout made instant, so the backoff doesn't slow the suite.

interface Route {
  match: string;
  method?: string;
  status?: number;
  body?: unknown;
  /** Answer this route only this many times, then fall through to the next match. */
  times?: number;
}

/** Runs `code` (an ES module body with `gh` bound to github.ts) against stubbed routes. */
function run(code: string, routes: Route[]) {
  const dir = mkdtempSync(join(tmpdir(), 'github-retry-'));
  try {
    const log = join(dir, 'calls.log');
    writeFileSync(log, '');
    const stub = join(dir, 'stub.mjs');
    writeFileSync(
      stub,
      `import { appendFileSync } from 'node:fs';
const routes = ${JSON.stringify(routes)};
const used = routes.map(() => 0);
const realTimeout = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms, ...a) => { if (ms > 1000) appendFileSync(${JSON.stringify(log)}, 'SLEEP ' + ms + '\\n'); return realTimeout(fn, 0, ...a); };
globalThis.fetch = async (url, init = {}) => {
  const method = init.method ?? 'GET';
  appendFileSync(${JSON.stringify(log)}, method + ' ' + url + '\\n');
  const i = routes.findIndex((r, n) => (r.method ?? 'GET') === method && url.includes(r.match) && (r.times === undefined || used[n] < r.times));
  if (i < 0) return new Response('not stubbed', { status: 404 });
  used[i]++;
  const r = routes[i];
  return new Response(JSON.stringify(r.body ?? {}), { status: r.status ?? 200, headers: { 'content-type': 'application/json' } });
};
`,
    );
    const script = join(dir, 'script.mjs');
    writeFileSync(script, `import * as gh from ${JSON.stringify(pathToFileURL(resolve('.github/agents/github.ts')).href)};\n${code}\n`);
    const res = spawnSync(process.execPath, ['--import', pathToFileURL(stub).href, script], {
      env: { PATH: process.env.PATH, GITHUB_REPOSITORY: 'owner/repo', GITHUB_TOKEN: 'x' },
      encoding: 'utf8',
    });
    const calls = readFileSync(log, 'utf8').trim().split('\n').filter(Boolean);
    return { status: res.status, out: `${res.stdout}${res.stderr}`, calls };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const OUTAGE = { status: 503, body: { message: 'Service Unavailable' } };

test.describe('github.ts retries a read GitHub answers 5xx (#1254)', () => {
  test('a GET answered 503 once and then 200 succeeds', () => {
    const r = run(`const i = await gh.api('/issues/1'); console.log('GOT ' + i.number);`, [
      { match: '/repos/owner/repo/issues/1', ...OUTAGE, times: 1 },
      { match: '/repos/owner/repo/issues/1', body: { number: 1 } },
    ]);
    expect(r.status, r.out).toBe(0);
    expect(r.out).toContain('GOT 1');
    expect(r.calls).toEqual(['GET https://api.github.com/repos/owner/repo/issues/1', `SLEEP ${DELAYS_MS[0]}`, 'GET https://api.github.com/repos/owner/repo/issues/1']);
  });

  test('a paged read (all) retries too', () => {
    const r = run(`const l = await gh.all('/issues?state=open'); console.log('GOT ' + l.length);`, [
      { match: '/issues?state=open', ...OUTAGE, times: 2 },
      { match: '/issues?state=open', body: [{ number: 1 }, { number: 2 }] },
    ]);
    expect(r.status, r.out).toBe(0);
    expect(r.out).toContain('GOT 2');
    expect(r.calls.filter((c) => c.startsWith('GET'))).toHaveLength(3);
  });

  test('a GraphQL query is a read and retries', () => {
    const r = run(`const d = await gh.post('https://api.github.com/graphql', { query: 'query { viewer { login } }' }); console.log('GOT ' + JSON.stringify(d));`, [
      { method: 'POST', match: '/graphql', ...OUTAGE, times: 1 },
      { method: 'POST', match: '/graphql', body: { data: { viewer: { login: 'a' } } } },
    ]);
    expect(r.status, r.out).toBe(0);
    expect(r.calls.filter((c) => c.startsWith('POST'))).toHaveLength(2);
  });

  test('still 5xx after every try: fails as today, after TRIES tries', () => {
    const r = run(`await gh.api('/issues/1');`, [{ match: '/issues/1', ...OUTAGE }]);
    expect(r.status).not.toBe(0);
    expect(r.out).toContain('GET /issues/1: 503');
    expect(r.calls.filter((c) => c.startsWith('GET'))).toHaveLength(TRIES);
  });

  test('a 404 is not retried', () => {
    const r = run(`await gh.api('/issues/1').catch((e) => console.log('STATUS ' + e.status));`, [{ match: '/issues/1', status: 404 }]);
    expect(r.out).toContain('STATUS 404');
    expect(r.calls).toEqual(['GET https://api.github.com/repos/owner/repo/issues/1']);
  });
});

test.describe('a write is never repeated (#1254, as #474)', () => {
  test('a POST answered 503 is sent once and fails', () => {
    const r = run(`await gh.post('/issues/1/comments', { body: 'hi' });`, [
      { method: 'POST', match: '/issues/1/comments', ...OUTAGE, times: 1 },
      { method: 'POST', match: '/issues/1/comments', status: 201 },
    ]);
    expect(r.status).not.toBe(0);
    expect(r.out).toContain('POST /issues/1/comments: 503');
    expect(r.calls).toEqual(['POST https://api.github.com/repos/owner/repo/issues/1/comments']);
  });

  test('a DELETE, PATCH or GraphQL mutation answered 503 is sent once', () => {
    for (const [code, method] of [
      [`await gh.api('/issues/1/labels/x', { method: 'DELETE' });`, 'DELETE'],
      [`await gh.post('/issues/1', { state: 'closed' }, 'PATCH');`, 'PATCH'],
      [`await gh.post('https://api.github.com/graphql', { query: 'mutation($id:ID!){pinIssue(input:{issueId:$id}){issue{number}}}', variables: { id: 'x' } });`, 'POST'],
    ] as const) {
      const r = run(code, [{ method, match: 'api.github.com', ...OUTAGE }]);
      expect(r.status, code).not.toBe(0);
      expect(r.calls, code).toHaveLength(1);
    }
  });

  test('isRead: a GET, or a GraphQL query; never a write or a mutation', () => {
    const gql = 'https://api.github.com/graphql';
    expect(isRead('https://api.github.com/repos/o/r/issues', {})).toBe(true);
    expect(isRead('https://api.github.com/repos/o/r/issues', { method: 'GET' })).toBe(true);
    expect(isRead(gql, { method: 'POST', body: JSON.stringify({ query: 'query($n:Int!){ a }' }) })).toBe(true);
    expect(isRead(gql, { method: 'POST', body: JSON.stringify({ query: '{ viewer { login } }' }) })).toBe(true);
    expect(isRead(gql, { method: 'POST', body: JSON.stringify({ query: '  mutation { a }' }) })).toBe(false);
    expect(isRead(gql, { method: 'POST', body: JSON.stringify({ query: '# note\nmutation { a }' }) })).toBe(false);
    expect(isRead(gql, { method: 'POST', body: 'not json' })).toBe(false);
    expect(isRead(gql, { method: 'POST' })).toBe(false);
    expect(isRead('https://api.github.com/repos/o/r/dispatches', { method: 'POST', body: JSON.stringify({ query: '{ a }' }) })).toBe(false);
    for (const method of ['POST', 'PATCH', 'PUT', 'DELETE']) expect(isRead('https://api.github.com/repos/o/r/issues/1', { method })).toBe(false);
  });
});

test.describe('one rule, shared (#1254 settled decision 2)', () => {
  test("the agents' retry.ts is byte for byte the Policy check's", () => {
    expect(readFileSync('.github/agents/retry.ts', 'utf8')).toBe(readFileSync('.github/policy/retry.ts', 'utf8'));
  });

  test('github.ts sends its reads through withRetry and isRead', () => {
    const src = readFileSync('.github/agents/github.ts', 'utf8');
    expect(src).toContain("from './retry.ts'");
    expect(src).toMatch(/isRead\(url, init\)\s*\?\s*await withRetry\(/);
  });

  for (const [script, step] of [
    ['.github/agents/dispatch.ts', "the dispatcher's Fill free slots"],
    ['.github/agents/review-context.ts', "the review's Write the prompt file"],
  ] as const) {
    test(`${step} (${script}) calls GitHub only through github.ts`, () => {
      const src = readFileSync(script, 'utf8');
      expect(src).toMatch(/from '\.\/github\.ts'/);
      expect(src).not.toMatch(/[^.\w]fetch\(|fetchWithLimit\(/);
    });
  }

  test('the workflows run those scripts in those steps', () => {
    expect(readFileSync('.github/workflows/review.yml', 'utf8')).toMatch(/name: Write the prompt file[\s\S]{0,600}?run: node \.github\/agents\/review-context\.ts/);
    expect(readFileSync('.github/workflows/dispatcher.yml', 'utf8')).toMatch(/name: Fill free slots[\s\S]{0,1500}?run: node \.github\/agents\/dispatch\.ts/);
  });
});
