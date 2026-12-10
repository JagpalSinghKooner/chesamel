import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { closeAlsoTickets, REFUSED_LABELS } from '../.github/agents/also-close';
import type { Client } from '../.github/agents/parent-close';

// #1174 (security review #1134, finding M5): an `Also:` line closed any issue
// it named. Now it closes only an open issue with exactly one `role:` label
// under the merged ticket's own parent, never one carrying `paused`,
// `production-red`, `consolidation-failed`, `watch-failed`, `status` or
// `security`; a refused number gets no write at all and is listed in the
// after-merge step summary.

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
const writes = (calls: Call[]) => calls.filter((c) => c.method !== 'GET');
const labels = (...names: string[]) => names.map((name) => ({ name }));

// The merged ticket is #10, a child of #1; #11 is its sibling.
const PARENT = { number: 1, state: 'open' };
const sibling = (n: number, ...extra: string[]) => ({
  [`/issues/${n}`]: { number: n, title: `Sibling ${n}`, state: 'open', labels: labels('role:developer', ...extra) },
  [`/issues/${n}/parent`]: PARENT,
  [`/issues/${n}/comments`]: [],
  [`/issues/${n}/dependencies/blocking`]: [],
});
const base = { '/issues/10/parent': PARENT };

function run(routes: Record<string, unknown>, also: number[]) {
  const { gh, calls } = memory({ ...base, ...routes });
  const refused: { n: number; reason: string }[] = [];
  const opts = { ticket: 10, pr: 99, prUrl: 'https://github.com/o/r/pull/99', handoff: 'The handoff.', refuse: (n: number, reason: string) => refused.push({ n, reason }) };
  return closeAlsoTickets(gh, also, opts, quiet).then((closed) => ({ closed, refused, calls }));
}

test.describe('closeAlsoTickets refuses what is not a Role sibling (#1174)', () => {
  test('a Role ticket under the same parent still gets the handoff and closes', async () => {
    const { closed, refused, calls } = await run(sibling(11), [11]);
    expect(closed).toEqual([11]);
    expect(refused).toEqual([]);
    expect(writes(calls).at(-1)).toEqual({ method: 'PATCH', path: '/issues/11', body: { state: 'closed', state_reason: 'completed' } });
  });

  test('Also: #<paused issue> closes nothing, and is listed as refused', async () => {
    const { closed, refused, calls } = await run(
      { '/issues/20': { number: 20, title: 'Pause the queue', state: 'open', labels: labels('paused') }, '/issues/20/parent': PARENT },
      [20],
    );
    expect(closed).toEqual([]);
    expect(writes(calls)).toEqual([]);
    expect(refused.map((r) => r.n)).toEqual([20]);
    expect(refused[0].reason).toContain('paused');
  });

  test('a paused issue that is otherwise a Role sibling is still refused', async () => {
    const { closed, calls } = await run(sibling(21, 'paused'), [21]);
    expect(closed).toEqual([]);
    expect(writes(calls)).toEqual([]);
  });

  for (const label of ['paused', 'production-red', 'consolidation-failed', 'watch-failed', 'status', 'security']) {
    test(`an issue labelled ${label} is refused with no write`, async () => {
      const { closed, refused, calls } = await run(sibling(30, label), [30]);
      expect(closed).toEqual([]);
      expect(writes(calls)).toEqual([]);
      expect(refused[0].reason).toContain(label);
    });
  }

  test('the refused labels are exactly the ticket\'s six', () => {
    expect([...REFUSED_LABELS].sort()).toEqual(['consolidation-failed', 'paused', 'production-red', 'security', 'status', 'watch-failed']);
  });

  test('no role: label, or two, is refused', async () => {
    const r = await run(
      {
        '/issues/40': { number: 40, title: 'No role', state: 'open', labels: labels('needs-triage') },
        '/issues/40/parent': PARENT,
        '/issues/41': { number: 41, title: 'Two roles', state: 'open', labels: labels('role:developer', 'role:designer') },
        '/issues/41/parent': PARENT,
      },
      [40, 41],
    );
    expect(r.closed).toEqual([]);
    expect(writes(r.calls)).toEqual([]);
    expect(r.refused.map((x) => x.n)).toEqual([40, 41]);
  });

  test('a Role ticket under another parent, or under none, is refused', async () => {
    const r = await run(
      {
        ...sibling(50),
        '/issues/50/parent': { number: 2, state: 'open' },
        '/issues/51': { number: 51, title: 'No parent', state: 'open', labels: labels('role:developer') },
      },
      [50, 51],
    );
    expect(r.closed).toEqual([]);
    expect(writes(r.calls)).toEqual([]);
    expect(r.refused.map((x) => x.n)).toEqual([50, 51]);
  });

  test('with no parent on the merged ticket, every Also: number is refused', async () => {
    const { gh, calls } = memory(sibling(11)); // no /issues/10/parent: a 404
    const refused: number[] = [];
    const closed = await closeAlsoTickets(gh, [11], { ticket: 10, pr: 99, prUrl: 'u', handoff: 'h', refuse: (n) => refused.push(n) }, quiet);
    expect(closed).toEqual([]);
    expect(refused).toEqual([11]);
    expect(writes(calls)).toEqual([]);
  });

  test('an already closed issue is refused, so its parent is never checked through it', async () => {
    const r = await run({ ...sibling(60), '/issues/60': { number: 60, title: 'Done', state: 'closed', labels: labels('role:developer') } }, [60]);
    expect(r.closed).toEqual([]);
    expect(writes(r.calls)).toEqual([]);
    expect(r.refused[0].reason).toContain('closed');
  });

  test('a pull request or a missing issue is refused too', async () => {
    const r = await run({ '/issues/70': { number: 70, title: 'A pull request', state: 'open', pull_request: {} } }, [70, 71]);
    expect(r.closed).toEqual([]);
    expect(writes(r.calls)).toEqual([]);
    expect(r.refused.map((x) => x.n)).toEqual([70, 71]);
  });

  test('one refused number leaves the good sibling beside it to close', async () => {
    const r = await run({ ...sibling(11), '/issues/20': { number: 20, title: 'Pause', state: 'open', labels: labels('paused') } }, [20, 11]);
    expect(r.closed).toEqual([11]);
    expect(r.refused.map((x) => x.n)).toEqual([20]);
    expect(writes(r.calls).every((c) => c.path.startsWith('/issues/11'))).toBe(true);
  });
});

test.describe('after-merge.ts lists refused numbers in its summary (#1174)', () => {
  const s = readFileSync('.github/agents/after-merge.ts', 'utf8');
  test('passes the merged ticket and a refuse callback, and writes to the step summary', () => {
    expect(s).toMatch(/closeAlsoTickets\([\s\S]*?ticket,[\s\S]*?refuse/);
    expect(s).toMatch(/GITHUB_STEP_SUMMARY/);
  });
});
