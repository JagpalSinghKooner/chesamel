import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { callLine, isGraphql } from '../.github/agents/call-count.ts';

// #466 (ADR-0012 decision 4): the shared GitHub clients count their own calls,
// REST and GraphQL, each retried attempt again, and the step's summary gets
// "This run: n GitHub calls (REST r, GraphQL g)" at exit. Each test runs a
// real client in its own Node process with fetch() stubbed, as GitHub Actions would.

interface Route {
  match: string;
  method?: string;
  status?: number;
  headers?: Record<string, string>;
  body?: unknown;
  times?: number;
}

function run(script: string, env: Record<string, string>, routes: Route[], opts: { summary?: boolean } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'call-count-'));
  try {
    const summary = join(dir, 'summary.md');
    const output = join(dir, 'output');
    writeFileSync(output, '');
    const stub = join(dir, 'stub.mjs');
    writeFileSync(
      stub,
      `const routes = ${JSON.stringify(routes)};
const used = routes.map(() => 0);
const realTimeout = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms, ...a) => realTimeout(fn, 0, ...a);
globalThis.fetch = async (input, init = {}) => {
  const url = typeof input === 'string' ? input : input.url ?? String(input);
  const method = init.method ?? 'GET';
  const i = routes.findIndex((r, n) => (r.method ?? 'GET') === method && url.includes(r.match) && (r.times === undefined || used[n] < r.times));
  if (i < 0) return new Response('not stubbed: ' + method + ' ' + url, { status: 418 });
  used[i]++;
  const r = routes[i];
  const text = typeof r.body === 'string' ? r.body : JSON.stringify(r.body ?? {});
  return new Response(r.status === 204 ? null : text, { status: r.status ?? 200, headers: { 'content-type': typeof r.body === 'string' ? 'text/plain' : 'application/json', ...(r.headers ?? {}) } });
};
`,
    );
    const target = script.startsWith('driver:') ? join(dir, 'driver.mjs') : resolve(script);
    if (script.startsWith('driver:')) writeFileSync(target, script.slice('driver:'.length));
    const res = spawnSync(process.execPath, ['--import', pathToFileURL(stub).href, target], {
      env: {
        PATH: process.env.PATH ?? '',
        GITHUB_REPOSITORY: 'owner/repo',
        GITHUB_TOKEN: 'x',
        GITHUB_OUTPUT: output,
        ...(opts.summary === false ? {} : { GITHUB_STEP_SUMMARY: summary }),
        ...env,
      },
      encoding: 'utf8',
    });
    return { status: res.status, out: `${res.stdout}${res.stderr}`, summary: existsSync(summary) ? readFileSync(summary, 'utf8') : null };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const github = pathToFileURL(resolve('.github/agents/github.ts')).href;
const LIMITED: Omit<Route, 'match'> = { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 30) }, body: '{"message":"API rate limit exceeded"}', times: 1 };

test.describe('the counter', () => {
  test('one shared module: the policy copy is byte-for-byte the agents one', () => {
    expect(readFileSync('.github/policy/call-count.ts', 'utf8')).toBe(readFileSync('.github/agents/call-count.ts', 'utf8'));
  });

  test('the line, and GraphQL told apart from REST', () => {
    expect(callLine({ rest: 12, graphql: 3 })).toBe('This run: 15 GitHub calls (REST 12, GraphQL 3)');
    expect(callLine({ rest: 0, graphql: 0 })).toBe('This run: 0 GitHub calls (REST 0, GraphQL 0)');
    expect(callLine({ rest: 1, graphql: 0 })).toBe('This run: 1 GitHub call (REST 1, GraphQL 0)');
    expect(isGraphql('https://api.github.com/graphql')).toBe(true);
    expect(isGraphql('https://api.github.com/repos/owner/repo/issues/1')).toBe(false);
    expect(isGraphql('https://api.github.com/repos/owner/graphql/issues')).toBe(false);
  });

  test('every client sends its requests through the counter and prints the line', () => {
    for (const f of ['.github/agents/rate-limit.ts', '.github/policy/rate-limit.ts']) expect(readFileSync(f, 'utf8')).toContain('fetch: (...a) => countedFetch(...a),');
    for (const f of ['.github/agents/github.ts', '.github/policy/run.ts', '.github/policy/hold-run.ts']) expect(readFileSync(f, 'utf8')).toContain('printCallCountAtExit();');
    // #435: run.ts sends every request through fetchWithLimit(), which counts each attempt; no bare fetch() is left to miss.
    const run = readFileSync('.github/policy/run.ts', 'utf8');
    expect(run).toContain("import { printCallCountAtExit } from './call-count.ts';");
    expect(run).toContain("import { fetchWithLimit } from './rate-limit.ts';");
    expect(run).not.toMatch(/[^.\w]fetch\(/);
  });
});

test.describe('.github/agents/github.ts', () => {
  const driver = `import { api, post } from '${github}';
await api('/issues/1');
await post('https://api.github.com/graphql', { query: '{ viewer { login } }' });
await api('/issues/2/comments');
if (process.env.FAIL) throw new Error('boom');
`;
  const routes: Route[] = [
    { match: '/issues/2/comments', ...LIMITED },
    { match: '/issues/2/comments', body: [] },
    { match: '/issues/1', body: { number: 1 } },
    { method: 'POST', match: '/graphql', body: { data: { viewer: { login: 'x' } } } },
  ];

  test('REST and GraphQL counted, a request retried for the API limit counted twice (#435)', () => {
    const r = run(`driver:${driver}`, {}, routes);
    expect(r.status, r.out).toBe(0);
    expect(r.summary).toBe('This run: 4 GitHub calls (REST 3, GraphQL 1)\n\n');
  });

  test('a run that fails still says what it spent', () => {
    const r = run(`driver:${driver}`, { FAIL: '1' }, routes);
    expect(r.status).not.toBe(0);
    expect(r.out).toContain('boom');
    expect(r.summary).toBe('This run: 4 GitHub calls (REST 3, GraphQL 1)\n\n');
  });

  test('no GITHUB_STEP_SUMMARY: nothing written, nothing broken', () => {
    const r = run(`driver:${driver}`, {}, routes, { summary: false });
    expect(r.status, r.out).toBe(0);
    expect(r.summary).toBeNull();
  });

  test('a real script, the forwarder, prints the line once', () => {
    const dir = mkdtempSync(join(tmpdir(), 'call-count-event-'));
    try {
      const event = join(dir, 'event.json');
      writeFileSync(event, JSON.stringify({ action: 'unlabeled', sender: { login: 'JagpalSinghKooner' }, label: { name: 'needs-human' }, issue: { number: 365, labels: [] } }));
      const r = run('.github/agents/forward.ts', { GITHUB_EVENT_NAME: 'issues', GITHUB_EVENT_PATH: event, GITHUB_SERVER_URL: 'https://github.com' }, [{ method: 'POST', match: '/dispatches', status: 204 }]);
      expect(r.status, r.out).toBe(0);
      expect(r.summary).toBe('This run: 1 GitHub call (REST 1, GraphQL 0)\n\n');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('a script that also loads the policy copy (the dispatcher reads ../policy/hold.ts) counts once, one line', () => {
    const both = `import { countedFetch as a } from '${pathToFileURL(resolve('.github/policy/call-count.ts')).href}';
import { printCallCountAtExit } from '${pathToFileURL(resolve('.github/policy/call-count.ts')).href}';
import { api } from '${github}';
printCallCountAtExit();
await api('/issues/1');
await a('https://api.github.com/repos/owner/repo/issues/1');
`;
    const r = run(`driver:${both}`, {}, routes);
    expect(r.status, r.out).toBe(0);
    expect(r.summary).toBe('This run: 2 GitHub calls (REST 2, GraphQL 0)\n\n');
  });
});

test.describe('.github/policy/hold-run.ts', () => {
  test('counts its calls, the retried one twice', () => {
    const r = run('.github/policy/hold-run.ts', { MODE: 'decide', EVENT: 'workflow_run', RUN_ID: '1' }, [
      { match: '/issues?state=all', ...LIMITED },
      { match: '/issues?state=all', body: [] },
    ]);
    expect(r.status, r.out).toBe(0);
    expect(r.summary).toBe('This run: 2 GitHub calls (REST 2, GraphQL 0)\n\n');
  });
});

test.describe('.github/policy/run.ts', () => {
  const scopes = readFileSync('site-agents/scopes.json', 'utf8');
  // The Project Manager's own pull request, wholly theirs (#1175): one commit by
  // them and one push by them, so run.ts also reads the branch's activity.
  const pr = { head: { sha: 'h1', ref: '5-thing', repo: { full_name: 'owner/repo' } }, base: { sha: 'b1', ref: 'main' }, user: { login: 'JagpalSinghKooner' }, body: 'Ticket: #5', commits: 1 };

  test('REST and GraphQL counted', () => {
    const r = run('.github/policy/run.ts', { PR_NUMBER: '5', DRY_RUN: '1' }, [
      { match: '/pulls/5/files', body: [] },
      { match: '/pulls/5/commits', body: [{ sha: 'h1', author: { login: 'JagpalSinghKooner' }, commit: { message: 'A change' } }] },
      { match: '/activity', body: [{ after: 'h1', actor: { login: 'JagpalSinghKooner' } }] },
      { match: '/pulls/5/reviews', body: [] },
      { match: '/pulls/5', body: pr },
      { method: 'POST', match: '/graphql', body: { data: { repository: { pullRequest: { closingIssuesReferences: { nodes: [] } }, issue: { parent: null } } } } },
      { match: '/contents/site-agents/scopes.json', body: scopes },
      { match: '/issues/5', body: { labels: [{ name: 'role:developer' }] } },
      { match: '/issues?state=all', body: [] },
    ]);
    expect(r.status, r.out).toBe(0);
    expect(r.summary).toBe('This run: 10 GitHub calls (REST 8, GraphQL 2)\n\n');
  });

  test('each 5xx retry is counted (#371), and a check that could not run still prints the line', () => {
    const r = run('.github/policy/run.ts', { PR_NUMBER: '5', DRY_RUN: '1' }, [{ match: '/pulls/5', status: 502, body: 'Bad Gateway' }]);
    expect(r.status).not.toBe(0);
    expect(r.summary).toBe('This run: 3 GitHub calls (REST 3, GraphQL 0)\n\n');
  });
});
