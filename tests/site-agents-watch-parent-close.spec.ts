import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'yaml';
import { closeSplitParent, requestDone, requestDoneOutput, type Client } from '../.github/agents/parent-close';

// #680: when the Coordinator's watch closes a ticket whose pull request merged
// (#632), or a refresh closes a stale ticket as done or a duplicate (#633), a
// split parent whose last open child that was closes too and its whole-request
// check starts, as after-merge.ts does. One rule, parent-close.ts, for all four
// scripts that close a ticket.

const src = (f: string) => readFileSync(f, 'utf8');

// ---------------------------------------------------------------- the rule

type Call = { method: string; path: string; body: unknown };
function memory(routes: Record<string, unknown>): { gh: Client; calls: Call[] } {
  const calls: Call[] = [];
  const get = async (path: string) => {
    calls.push({ method: 'GET', path, body: null });
    if (!(path in routes)) throw Object.assign(new Error(`404 ${path}`), { status: 404 });
    const r = routes[path];
    if (r instanceof Error) throw r;
    return r;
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

test.describe('closeSplitParent', () => {
  test("the last open child closes its parent, which it returns", async () => {
    const { gh, calls } = memory({ '/issues/60/parent': { number: 600, state: 'open' }, '/issues/600/sub_issues': [{ number: 60, state: 'closed' }, { number: 61, state: 'closed' }] });
    expect(await closeSplitParent(gh, 60, quiet)).toBe(600);
    expect(calls.filter((c) => c.method !== 'GET')).toEqual([{ method: 'PATCH', path: '/issues/600', body: { state: 'closed', state_reason: 'completed' } }]);
  });

  test('a parent with an open child, a closed parent or no parent stays as it is', async () => {
    for (const routes of [
      { '/issues/60/parent': { number: 600, state: 'open' }, '/issues/600/sub_issues': [{ number: 60, state: 'closed' }, { number: 61, state: 'open' }] },
      { '/issues/60/parent': { number: 600, state: 'closed' }, '/issues/600/sub_issues': [{ number: 60, state: 'closed' }] },
      {},
    ]) {
      const { gh, calls } = memory(routes);
      expect(await closeSplitParent(gh, 60, quiet)).toBeNull();
      expect(calls.filter((c) => c.method !== 'GET')).toEqual([]);
    }
  });

  test('a parent lookup failing for any reason but 404 fails, never closes', async () => {
    const { gh, calls } = memory({ '/issues/60/parent': Object.assign(new Error('500'), { status: 500 }) });
    await expect(closeSplitParent(gh, 60, quiet)).rejects.toThrow('500');
    expect(calls.filter((c) => c.method !== 'GET')).toEqual([]);
  });

  test("request-done is the dispatcher's payload, from chesamel-bot, naming the child", () => {
    expect(requestDone(600, 60)).toEqual({ kind: 'request-done', ticket: 600, actor: 'chesamel-bot[bot]', message: 'last child #60 closed' });
  });

  test("the Coordinator's closed parents go out as one space-separated output, and none writes nothing", () => {
    const dir = mkdtempSync(join(tmpdir(), 'parent-close-'));
    try {
      const out = join(dir, 'output');
      writeFileSync(out, '');
      requestDoneOutput([], out);
      expect(readFileSync(out, 'utf8')).toBe('');
      requestDoneOutput([600, 700], out);
      expect(readFileSync(out, 'utf8')).toBe('request-done=600 700\n');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('every script that closes a ticket uses the one rule, and none keeps its own copy', () => {
    for (const f of ['after-merge.ts', 'designer-apply.ts', 'watch-apply.ts', 'refresh-apply.ts']) {
      const s = src(`.github/agents/${f}`);
      expect(s, f).toContain("from './parent-close.ts'");
      expect(s, f).toMatch(/closeSplitParent\(\{ api, post, all \}, /);
      expect(s, f).not.toMatch(/parentDone\(|\/parent`\)/);
    }
    // The two that hold Contents write fire request-done themselves; the Coordinator's pass it on.
    for (const f of ['after-merge.ts', 'designer-apply.ts']) expect(src(`.github/agents/${f}`)).toMatch(/dispatch\(requestDone\(parent, ticket\)\)/);
    for (const f of ['watch-apply.ts', 'refresh-apply.ts']) expect(src(`.github/agents/${f}`)).toContain('requestDoneOutput(closedParents)');
  });
});

// ---------------------------------------------------------------- the scripts, on a fake GitHub

// Routes keyed by method and path, with a `labels=` query kept; the Actions runs lists answer empty.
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
  dir = mkdtempSync(join(tmpdir(), 'site-agents-680-'));
});
test.afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});

type ScriptCall = { key: string; body: { state?: string; state_reason?: string } | null };
function script(file: string, env: Record<string, string>, routes: Record<string, unknown>, answer: object) {
  const n = ++ids;
  const output = join(dir, `output-${n}`);
  const answerFile = join(dir, `answer-${n}.json`);
  writeFileSync(output, '');
  writeFileSync(answerFile, JSON.stringify(answer));
  const r = spawnSync(process.execPath, ['--import', FAKE_FETCH, file], {
    env: { PATH: process.env.PATH ?? '', GITHUB_REPOSITORY: 'o/r', GITHUB_TOKEN: 't', JOB_TOKEN: 't', RUN_URL: 'https://run', GITHUB_OUTPUT: output, RESULT: 'success', OUTPUT_FILE: answerFile, MOCK_ROUTES: JSON.stringify(routes), ...env },
    encoding: 'utf8',
  });
  expect(r.status, r.stderr).toBe(0);
  const calls = r.stdout
    .split('\n')
    .filter((l) => l.startsWith('CALL '))
    .map((l) => JSON.parse(l.slice(5)) as ScriptCall);
  return { writes: calls.filter((c) => !c.key.startsWith('GET ')).map((c) => c.key), calls, output: readFileSync(output, 'utf8') };
}

const ago = (h: number) => new Date(Date.now() - h * 3600000).toISOString();
const BOT_USER = { login: 'chesamel-bot[bot]' };
const issue = (number: number, o: Record<string, unknown> = {}) => ({ number, title: `Ticket ${number}`, state: 'open', user: BOT_USER, labels: [], body: '- [x] Done', created_at: ago(30), ...o });
const PARENT = { 'GET /issues/60/parent': issue(600, { labels: [{ name: 'change-request' }] }) };

test.describe('watch-apply.ts closes a merged ticket, then its split parent', () => {
  // #60's pull request #70 merged but #60 stayed open; its parent is #600.
  const watchAnswer = { action: 'watch', summary: 'Nothing else.', tickets: [], watch: { duplicates: [], priorities: [], gates: [] } };
  const watch = (routes: Record<string, unknown>) =>
    script('.github/agents/watch-apply.ts', {}, {
      'GET /issues': [issue(60, { labels: [{ name: 'role:developer' }] })],
      'GET /pulls': [{ number: 70, merged_at: ago(5), user: BOT_USER, body: 'Ticket: #60', head: { ref: '60-x' } }],
      ...routes,
    }, watchAnswer);

  test('its last open child closed: the parent closes after it, and goes out for the whole-request check', () => {
    const { writes, calls, output } = watch({ ...PARENT, 'GET /issues/600/sub_issues': [issue(60, { state: 'closed' }), issue(61, { state: 'closed' })] });
    expect(writes).toEqual(['POST /issues/60/comments', 'DELETE /issues/60/labels/in-progress', 'PATCH /issues/60', 'PATCH /issues/600']);
    expect(calls.filter((c) => c.key === 'PATCH /issues/600').map((c) => c.body)).toEqual([{ state: 'closed', state_reason: 'completed' }]);
    expect(output).toBe('request-done=600\n');
  });

  test('a sibling still open: only the ticket closes, and nothing goes out', () => {
    const { writes, output } = watch({ ...PARENT, 'GET /issues/600/sub_issues': [issue(60, { state: 'closed' }), issue(61)] });
    expect(writes).toEqual(['POST /issues/60/comments', 'DELETE /issues/60/labels/in-progress', 'PATCH /issues/60']);
    expect(output).toBe('');
  });

  test('no parent: only the ticket closes', () => {
    const { writes, output } = watch({});
    expect(writes).toEqual(['POST /issues/60/comments', 'DELETE /issues/60/labels/in-progress', 'PATCH /issues/60']);
    expect(output).toBe('');
  });
});

test.describe('refresh-apply.ts closes a stale ticket as done or a duplicate, then its split parent', () => {
  const refresh = (refresh: object, routes: Record<string, unknown>) =>
    script('.github/agents/refresh-apply.ts', { TICKET: '60', MAIN_SHA: 'abcdef1234567' }, {
      'GET /issues/60': issue(60, { labels: [{ name: 'in-progress' }, { name: 'stale' }, { name: 'ready-for-agent' }, { name: 'role:developer' }] }),
      'GET /issues/60/labels': [{ name: 'in-progress' }, { name: 'stale' }, { name: 'ready-for-agent' }, { name: 'role:developer' }],
      ...routes,
    }, { action: 'refresh', summary: 'Checked it.', tickets: [], refresh });
  const lastChild = { 'GET /issues/600/sub_issues': [issue(60, { state: 'closed' })] };

  test('done: the ticket closes as completed, then its parent, which goes out', () => {
    const { writes, output } = refresh({ outcome: 'done', edits: [], evidence: 'Commit abc1234 did it.' }, { ...PARENT, ...lastChild });
    expect(writes.indexOf('PATCH /issues/60')).toBeGreaterThanOrEqual(0);
    expect(writes.indexOf('PATCH /issues/600')).toBeGreaterThan(writes.indexOf('PATCH /issues/60'));
    expect(output).toBe('request-done=600\n');
  });

  test('done with a sibling still open: the parent stays open', () => {
    const { writes, output } = refresh({ outcome: 'done', edits: [], evidence: 'Commit abc1234 did it.' }, { ...PARENT, 'GET /issues/600/sub_issues': [issue(60, { state: 'closed' }), issue(61)] });
    expect(writes).toContain('PATCH /issues/60');
    expect(writes).not.toContain('PATCH /issues/600');
    expect(output).toBe('');
  });

  test("duplicate, this one closing: the ticket closes as a duplicate, then its parent", () => {
    // #61 holds the Project Manager's answer, so it's the one kept.
    const { calls, writes, output } = refresh({ outcome: 'duplicate', edits: [], keep: 61, adds: 'Nothing' }, {
      ...PARENT,
      ...lastChild,
      'GET /issues/61': issue(61),
      'GET /issues/61/comments': [{ user: { login: 'JagpalSinghKooner' }, body: 'Yes.' }],
    });
    expect(calls.find((c) => c.key === 'PATCH /issues/60')?.body).toEqual({ state: 'closed', state_reason: 'duplicate' });
    expect(writes.indexOf('PATCH /issues/600')).toBeGreaterThan(writes.indexOf('PATCH /issues/60'));
    expect(output).toBe('request-done=600\n');
  });

  test("duplicate, the other closing: the other's parent closes with it", () => {
    // #60 is the older and neither has answers, so #61 closes; it was #610's last open child.
    const { calls, writes, output } = refresh({ outcome: 'duplicate', edits: [], keep: 61, adds: 'Nothing' }, {
      'GET /issues/61': issue(61, { created_at: ago(1) }),
      'GET /issues/61/parent': issue(610),
      'GET /issues/610/sub_issues': [issue(61, { state: 'closed' })],
    });
    expect(calls.find((c) => c.key === 'PATCH /issues/61')?.body).toEqual({ state: 'closed', state_reason: 'duplicate' });
    expect(writes).not.toContain('PATCH /issues/60');
    expect(writes.indexOf('PATCH /issues/610')).toBeGreaterThan(writes.indexOf('PATCH /issues/61'));
    expect(output).toBe('request-done=610\n');
  });

  test('an edit closes nothing and sends nothing out', () => {
    const { writes, output } = refresh({ outcome: 'edit', edits: [] }, { ...PARENT, ...lastChild });
    expect(writes.filter((w) => w.startsWith('PATCH'))).toEqual([]);
    expect(output).toBe('');
  });
});

// ---------------------------------------------------------------- the workflow

test.describe('role-coordinator.yml starts the whole-request check apply passes on', () => {
  const text = src('.github/workflows/role-coordinator.yml');
  const wf = parse(text);

  test("apply passes on its closeout's or its watch's closed parents", () => {
    expect(wf.jobs.apply.outputs['request-done']).toBe('${{ steps.closeout.outputs.request-done || steps.watch.outputs.request-done }}');
    expect(wf.jobs.apply.steps.find((s: { name?: string }) => s.name === 'Watch').id).toBe('watch');
    expect(wf.jobs.apply.steps.find((s: { id?: string }) => s.id === 'closeout')).toBeTruthy();
  });

  test('a job holding only actions: write, and no secret, starts mode check for each parent', () => {
    const job = wf.jobs['request-done'];
    expect(job.needs).toBe('apply');
    expect(job.if).toBe("always() && needs.apply.outputs.request-done != ''");
    expect(job.permissions).toEqual({ actions: 'write' });
    expect(job.environment).toBeUndefined();
    const body = JSON.stringify(job);
    expect(body).not.toMatch(/secrets\.|create-github-app-token/);
    const run = job.steps.find((s: { run?: string }) => s.run).run as string;
    expect(run).toContain('for n in $PARENTS');
    expect(run).toContain('*[!0-9]*');
    expect(run).toContain('gh workflow run role-coordinator.yml --repo "$GITHUB_REPOSITORY" --ref main -f mode=check -f ticket="$n"');
  });
});
