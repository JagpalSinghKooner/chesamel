import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { holdsParent, parentDone } from '../.github/agents/engine';
import { PARKED_CHILD_NOTE, coordinatorMode } from '../.github/agents/coordinator-rules';
import { childState, closeSplitParent, type Client } from '../.github/agents/parent-close';

// #948 (ADR-0016 decision 41, the Project Manager's Q11): a `parked` follow-up
// never holds its parent. A split parent closes with its last unparked child,
// so whatever that parent blocks is freed and wakes; the parked follow-ups stay
// open on their own. On 8 Dec 2026 #18's 15 parked follow-ups kept it open, and
// #19, blocked by #18, never reached the frontier.

const src = (f: string) => readFileSync(f, 'utf8');
const PM = 'JagpalSinghKooner';
const BOT = 'chesamel-bot[bot]';

test.describe('the rule', () => {
  test('a parked open child never holds its parent; any other open child does', () => {
    expect(holdsParent({ open: true, parked: true })).toBe(false);
    expect(holdsParent({ open: true })).toBe(true);
    expect(holdsParent({ open: true, parked: false })).toBe(true);
    expect(holdsParent({ open: false })).toBe(false);
  });

  test('a parent is done once every unparked child is closed', () => {
    expect(parentDone([{ open: false }, { open: true, parked: true }, { open: true, parked: true }])).toBe(true);
    expect(parentDone([{ open: false }, { open: true, parked: true }, { open: true }])).toBe(false);
    // Unchanged without parked children (decision 40).
    expect(parentDone([{ open: false }, { open: false }])).toBe(true);
    expect(parentDone([])).toBe(false);
    // Nothing closed yet: never done, even when every open child is parked.
    expect(parentDone([{ open: true, parked: true }])).toBe(false);
  });

  test("a sub-issue's `parked` label is what counts", () => {
    expect(childState({ number: 1, state: 'open', labels: [{ name: 'parked' }, { name: 'priority:low' }] })).toEqual({ open: true, parked: true });
    expect(childState({ number: 1, state: 'open', labels: [{ name: 'ready-for-agent' }] })).toEqual({ open: true, parked: false });
    expect(childState({ number: 1, state: 'closed' })).toEqual({ open: false, parked: false });
  });
});

// ---------------------------------------------------------------- closeSplitParent

type Call = { method: string; path: string; body: unknown };
function memory(routes: Record<string, unknown>): { gh: Client; calls: Call[] } {
  const calls: Call[] = [];
  const get = async (path: string) => {
    calls.push({ method: 'GET', path, body: null });
    if (!(path in routes)) throw Object.assign(new Error(`404 ${path}`), { status: 404 });
    return routes[path];
  };
  const gh: Client = {
    api: async <T>(path: string) => (await get(path)) as T,
    all: async <T>(path: string) => (await get(path)) as T[],
    post: async <T>(path: string, body: unknown, method = 'POST') => {
      calls.push({ method, path, body });
      return {} as T;
    },
  };
  return { gh, calls };
}
const quiet = () => {};
const parked = (number: number) => ({ number, state: 'open', labels: [{ name: 'parked' }, { name: 'priority:medium' }] });

test.describe('closeSplitParent, used by every close (after-merge, the Designer, the watch, a refresh)', () => {
  test('the last unparked child closing closes its parent, whatever parked follow-ups stay open', async () => {
    const { gh, calls } = memory({
      '/issues/60/parent': { number: 600, state: 'open' },
      '/issues/600/sub_issues': [{ number: 60, state: 'closed', labels: [] }, parked(61), parked(62)],
    });
    expect(await closeSplitParent(gh, 60, quiet)).toBe(600);
    expect(calls.filter((c) => c.method !== 'GET')).toEqual([{ method: 'PATCH', path: '/issues/600', body: { state: 'closed', state_reason: 'completed' } }]);
    // The parked follow-ups themselves are left as they are.
    expect(calls.some((c) => c.method !== 'GET' && /\/issues\/6[12]\b/.test(c.path))).toBe(false);
  });

  test('an unparked sibling still open keeps the parent open', async () => {
    const { gh, calls } = memory({
      '/issues/60/parent': { number: 600, state: 'open' },
      '/issues/600/sub_issues': [{ number: 60, state: 'closed', labels: [] }, parked(61), { number: 63, state: 'open', labels: [{ name: 'ready-for-agent' }] }],
    });
    expect(await closeSplitParent(gh, 60, quiet)).toBeNull();
    expect(calls.filter((c) => c.method !== 'GET')).toEqual([]);
  });
});

// ---------------------------------------------------------------- the whole-request check

test.describe("the Coordinator's whole-request check", () => {
  test('a parent whose open children are all parked is checked', () => {
    expect(coordinatorMode({ author: PM, labels: ['change-request'], open: false }, [{ open: false }, { open: true, parked: true }])).toBe('check');
    expect(coordinatorMode({ author: PM, labels: ['change-request'], open: false }, [{ open: false }, { open: true, parked: true }, { open: true }])).toBeNull();
  });

  test("the dispatcher reads each sub-issue's parked label for it, and the check's context marks a parked child", () => {
    const dispatch = src('.github/agents/dispatch.ts');
    expect(dispatch).toContain("import { childState } from './parent-close.ts'");
    expect(dispatch).toMatch(/coordinatorMode\([\s\S]*?children\.map\(childState\),\s*\);/);
    const context = src('.github/agents/coordinator-context.ts');
    expect(context).toContain("labels(c).includes(PARKED) ? [PARKED_CHILD_NOTE] : []");
    expect(PARKED_CHILD_NOTE).toMatch(/never holds this request open/);
  });
});

// ---------------------------------------------------------------- the watch, on a fake GitHub

const FAKE_FETCH = `data:text/javascript,${encodeURIComponent(`
const routes = JSON.parse(process.env.MOCK_ROUTES || '{}');
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  const method = init.method || 'GET';
  const path = u.pathname.replace(/^\\/repos\\/o\\/r/, '');
  const label = u.searchParams.get('labels');
  const key = method + ' ' + path + (label ? '?labels=' + label : '');
  console.log('CALL ' + JSON.stringify({ key, body: init.body ? JSON.parse(init.body) : null }));
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  if (key in routes) return json(routes[key]);
  if (path.startsWith('/actions/workflows/')) return json({ workflow_runs: [] });
  if (method === 'GET' && path.endsWith('/parent')) return json({ message: 'Not Found' }, 404);
  return json(method === 'GET' ? [] : {});
};
`)}`;

let dir = '';
let ids = 0;
test.beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'site-agents-948-'));
});
test.afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});

const ago = (h: number) => new Date(Date.now() - h * 3600000).toISOString();
const issue = (number: number, o: Record<string, unknown> = {}) => ({ number, title: `Ticket ${number}`, state: 'open', user: { login: BOT }, labels: [], body: '- [x] Done', created_at: ago(30), ...o });

function watch(routes: Record<string, unknown>) {
  const n = ++ids;
  const output = join(dir, `output-${n}`);
  const answer = join(dir, `answer-${n}.json`);
  writeFileSync(output, '');
  writeFileSync(answer, JSON.stringify({ action: 'watch', summary: 'Nothing else.', tickets: [], watch: { duplicates: [], priorities: [], gates: [] } }));
  const r = spawnSync(process.execPath, ['--import', FAKE_FETCH, '.github/agents/watch-apply.ts'], {
    env: {
      PATH: process.env.PATH ?? '',
      GITHUB_REPOSITORY: 'o/r',
      GITHUB_TOKEN: 't',
      JOB_TOKEN: 't',
      RUN_URL: 'https://run',
      GITHUB_OUTPUT: output,
      RESULT: 'success',
      OUTPUT_FILE: answer,
      MOCK_ROUTES: JSON.stringify({
        'GET /issues': [issue(60, { labels: [{ name: 'role:developer' }] })],
        'GET /pulls': [{ number: 70, merged_at: ago(5), user: { login: BOT }, body: 'Ticket: #60', head: { ref: '60-x' } }],
        ...routes,
      }),
    },
    encoding: 'utf8',
  });
  expect(r.status, r.stderr).toBe(0);
  const writes = r.stdout
    .split('\n')
    .filter((l) => l.startsWith('CALL '))
    .map((l) => (JSON.parse(l.slice(5)) as { key: string }).key)
    .filter((k) => !k.startsWith('GET '));
  return { writes, output: readFileSync(output, 'utf8'), stdout: r.stdout };
}

test.describe("the watch's close of a ticket whose pull request merged", () => {
  test('its own parked follow-ups never keep it open', () => {
    const { writes } = watch({ 'GET /issues/60/sub_issues': [parked(61), parked(62)] });
    expect(writes).toContain('PATCH /issues/60');
  });

  test('an unparked open sub-issue still does', () => {
    const { writes, stdout } = watch({ 'GET /issues/60/sub_issues': [parked(61), issue(62, { labels: [{ name: 'ready-for-agent' }] })] });
    expect(writes).not.toContain('PATCH /issues/60');
    expect(stdout).toContain('#60: left open (1 open sub-issue(s))');
  });

  test('its split parent, held only by parked follow-ups, closes after it and goes out for the check', () => {
    const { writes, output } = watch({
      'GET /issues/60/parent': issue(600, { labels: [{ name: 'change-request' }] }),
      'GET /issues/600/sub_issues': [issue(60, { state: 'closed' }), parked(61)],
    });
    expect(writes.indexOf('PATCH /issues/600')).toBeGreaterThan(writes.indexOf('PATCH /issues/60'));
    expect(output).toBe('request-done=600\n');
  });
});
