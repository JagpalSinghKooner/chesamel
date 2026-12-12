import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { readBlockers, readRunLookups, type Get, type Graphql } from '../.github/agents/status-reads.ts';
import { blockersFrom, nextBody, refreshes, storedLine, storedLineOf, storedOf, type Stored, type StatusInput, type Trigger } from '../.github/agents/status-rules.ts';
import { CHECK_JOB, PAGES_STEP, STAND_IN_STEP, jobsPath } from '../.github/agents/production-rules.ts';

// #458 (part of #432): a status run read each Actions run's jobs (64 calls,
// production's last good deploy and Consolidation's last run) and each ready
// ticket's blockers (37 calls) every time. Now the run lookups are kept in a
// hidden line of the body and read again only after a finished Production
// check or Consolidation run, and the blockers come from one GraphQL query.

const JOBS = /^\/actions\/runs\/\d+\/jobs/;
const NOW = '2026-12-06T10:00:00Z';

/** A stand-in for GitHub's REST API: answers each path from `routes` and records it. */
function rest(routes: Record<string, unknown>, jobs: Record<number, unknown> = {}) {
  const calls: string[] = [];
  const get: Get = async <T>(path: string) => {
    calls.push(path);
    const m = path.match(/^\/actions\/runs\/(\d+)\/jobs/);
    if (m) {
      if (!(Number(m[1]) in jobs)) throw new Error(`no jobs for ${path}`);
      return jobs[Number(m[1])] as T;
    }
    const key = Object.keys(routes).find((k) => path.startsWith(k));
    if (!key) throw new Error(`unexpected ${path}`);
    return routes[key] as T;
  };
  return { get, calls };
}

const pagesPassed = { jobs: [{ name: CHECK_JOB, conclusion: 'success', steps: [{ name: PAGES_STEP, conclusion: 'success' }] }] };
const superseded = { jobs: [{ name: CHECK_JOB, conclusion: 'success', steps: [{ name: PAGES_STEP, conclusion: 'skipped' }] }] };
const applied = { jobs: [{ name: 'Apply', conclusion: 'success' }] };
const notApplied = { jobs: [{ name: 'Is it due', conclusion: 'success' }, { name: 'Apply', conclusion: 'skipped' }] };

const prodRun = (id: number, sha: string, at: string) => ({ id, head_sha: sha, conclusion: 'success', event: 'push', created_at: at, updated_at: at });
const consRun = (id: number, event: string, at: string) => ({ id, event, created_at: at });

/** The baseline's shape (#434's count): 20 superseded production runs before a checked one, 40 daily checks before an applied run. */
function busyRepo(redIssues: unknown[] = []) {
  const production = [...Array.from({ length: 20 }, (_, i) => prodRun(500 - i, `${'a'.repeat(39)}${i % 10}`, `2026-12-06T09:${String(59 - i).padStart(2, '0')}:00Z`)), prodRun(400, 'b'.repeat(40), '2026-12-06T08:00:00Z')];
  const schedule = [...Array.from({ length: 40 }, (_, i) => consRun(900 - i, 'schedule', `2026-12-05T${String(23 - (i % 24)).padStart(2, '0')}:07:00Z`)), consRun(800, 'schedule', '2026-12-01T06:07:00Z')];
  const jobs: Record<number, unknown> = { 400: pagesPassed, 800: applied };
  for (const r of production.slice(0, 20)) jobs[r.id] = superseded;
  for (const r of schedule.slice(0, 40)) jobs[r.id] = notApplied;
  return rest(
    {
      '/issues?state=all&labels=production-red': redIssues,
      '/actions/workflows/production-check.yml/runs': { workflow_runs: production },
      '/actions/workflows/consolidation.yml/runs?event=schedule': { workflow_runs: schedule },
      '/actions/workflows/consolidation.yml/runs?event=workflow_dispatch': { workflow_runs: [] },
    },
    jobs,
  );
}

const STORED: Stored = { lastGood: { sha: 'b'.repeat(40), at: '2026-12-06T08:00:00Z' }, consolidation: { id: 800, at: '2026-12-01T06:07:00Z' }, checked: {} };

const finished = (path: string, name: string, event = 'push'): Trigger => ({ name: 'workflow_run', event: { workflow_run: { path: `.github/workflows/${path}`, name, event } } });
const UNRELATED: Trigger[] = [
  { name: 'pull_request_target', event: {} },
  { name: 'issues', event: { label: { name: 'ready-for-agent' }, issue: { labels: [] } } },
  { name: 'check_run', event: {} },
  { name: 'workflow_dispatch', event: {} },
  finished('ci.yml', 'CI', 'pull_request'),
  finished('role-developer.yml', 'Developer', 'repository_dispatch'),
  // A Consolidation run an issue comment started can never be the last run.
  finished('consolidation.yml', 'Consolidation', 'issue_comment'),
];

test.describe('run lookups (#458 decision 1)', () => {
  test('a run woken by anything else makes no /actions/runs/<id>/jobs call and reuses the stored values', async () => {
    for (const trigger of UNRELATED) {
      const gh = busyRepo();
      const got = await readRunLookups({ get: gh.get, trigger, stored: STORED });
      expect(gh.calls.filter((c) => JOBS.test(c)), JSON.stringify(trigger)).toEqual([]);
      expect(gh.calls.filter((c) => c.startsWith('/actions/')), JSON.stringify(trigger)).toEqual([]);
      expect(got.lastGood).toEqual(STORED.lastGood);
      expect(got.consolidation).toEqual(STORED.consolidation);
      expect(got.read).toEqual({ production: false, consolidation: false });
      // Only the hold's red-issue list, as before.
      expect(gh.calls).toEqual(['/issues?state=all&labels=production-red&per_page=100']);
    }
  });

  test('a finished Production check run reads the last good deploy again', async () => {
    const gh = busyRepo();
    const got = await readRunLookups({ get: gh.get, trigger: finished('production-check.yml', 'Production check'), stored: { ...STORED, lastGood: { sha: 'c'.repeat(40), at: '2026-12-05T08:00:00Z' } } });
    expect(got.lastGood).toEqual({ sha: 'b'.repeat(40), at: '2026-12-06T08:00:00Z' });
    expect(got.read).toEqual({ production: true, consolidation: false });
    expect(gh.calls.filter((c) => JOBS.test(c))).toHaveLength(21);
    expect(got.stored.checked['400']).toBe(true);
    expect(got.stored.checked['500']).toBe(false);
  });

  test('a finished schedule or manual Consolidation run reads its last run again', async () => {
    for (const event of ['schedule', 'workflow_dispatch']) {
      const gh = busyRepo();
      const got = await readRunLookups({ get: gh.get, trigger: finished('consolidation.yml', 'Consolidation', event), stored: { ...STORED, consolidation: null } });
      expect(got.consolidation).toEqual({ id: 800, at: '2026-12-01T06:07:00Z' });
      expect(got.read).toEqual({ production: false, consolidation: true });
      expect(gh.calls.filter((c) => JOBS.test(c))).toHaveLength(41);
    }
  });

  test('with nothing stored yet it reads both once, as before', async () => {
    const gh = busyRepo();
    const got = await readRunLookups({ get: gh.get, trigger: UNRELATED[0], stored: null });
    expect(got.lastGood?.sha).toBe('b'.repeat(40));
    expect(got.consolidation?.id).toBe(800);
    expect(gh.calls.filter((c) => JOBS.test(c))).toHaveLength(62);
    // The next run, woken by anything else, reads none.
    const next = busyRepo();
    await readRunLookups({ get: next.get, trigger: UNRELATED[0], stored: got.stored });
    expect(next.calls.filter((c) => JOBS.test(c))).toEqual([]);
  });

  test("the hold's lift candidates are read once, then answered from the stored line", async () => {
    // A red issue closed before main's head passed: its candidate run's jobs decide the hold (#292).
    const red = [{ number: 300, state: 'closed', created_at: '2026-12-06T07:00:00Z', closed_at: '2026-12-06T07:30:00Z' }];
    const routes = (checked: unknown) =>
      rest(
        {
          '/issues?state=all&labels=production-red': red,
          '/commits/main': { sha: 'd'.repeat(40) },
          '/actions/workflows/production-check.yml/runs?branch=main&event=push&per_page=100': { workflow_runs: [{ ...prodRun(600, 'd'.repeat(40), '2026-12-06T08:30:00Z') }] },
        },
        { 600: checked },
      );
    const first = routes(superseded);
    const got = await readRunLookups({ get: first.get, trigger: UNRELATED[0], stored: STORED });
    expect(first.calls.filter((c) => JOBS.test(c))).toHaveLength(1);
    expect(got.hold).toEqual({ issue: 300, open: false, sha: 'd'.repeat(40) });
    expect(got.stored.checked).toEqual({ 600: false });

    const again = routes(superseded);
    const next = await readRunLookups({ get: again.get, trigger: UNRELATED[1], stored: got.stored });
    expect(again.calls.filter((c) => JOBS.test(c))).toEqual([]);
    expect(next.hold).toEqual(got.hold);

    // A stored pass lifts it, exactly as reading the jobs would.
    const passed = routes(pagesPassed);
    const lifted = await readRunLookups({ get: passed.get, trigger: UNRELATED[0], stored: { ...STORED, checked: { 600: true } } });
    expect(passed.calls.filter((c) => JOBS.test(c))).toEqual([]);
    expect(lifted.hold).toBeNull();
  });
});

test.describe('the last good deploy skips a stand-in run (#1103, #1089 decision 3)', () => {
  // A production check run on an engine-only main commit: its pages loaded, but on the deploy before it.
  const standIn = { jobs: [{ name: CHECK_JOB, conclusion: 'success', steps: [{ name: PAGES_STEP, conclusion: 'success' }, { name: STAND_IN_STEP, conclusion: 'success' }] }] };
  const realRun = { jobs: [{ name: CHECK_JOB, conclusion: 'success', steps: [{ name: PAGES_STEP, conclusion: 'success' }, { name: STAND_IN_STEP, conclusion: 'skipped' }] }] };

  test('a stand-in run newest gives the real deploy behind it, with no extra jobs call', async () => {
    const gh = rest(
      {
        '/issues?state=all&labels=production-red': [],
        '/actions/workflows/production-check.yml/runs': { workflow_runs: [prodRun(701, 'e'.repeat(40), '2026-12-06T09:30:00Z'), prodRun(700, 'f'.repeat(40), '2026-12-06T09:00:00Z')] },
      },
      { 701: standIn, 700: realRun },
    );
    const got = await readRunLookups({ get: gh.get, trigger: finished('production-check.yml', 'Production check'), stored: STORED });
    expect(got.lastGood).toEqual({ sha: 'f'.repeat(40), at: '2026-12-06T09:00:00Z' });
    // Each run's jobs read once.
    expect(gh.calls.filter((c) => JOBS.test(c))).toEqual([jobsPath(701), jobsPath(700)]);
    // The hold's stored answer is unchanged: a stand-in's passing check still counts for it (#1089).
    expect(got.stored.checked).toEqual({ 701: true, 700: true });
  });

  test("the same when the hold read the stand-in run first", async () => {
    // A red issue closed before main's head passed: the stand-in run on main's head is the hold's lift candidate.
    const red = [{ number: 300, state: 'closed', created_at: '2026-12-06T08:00:00Z', closed_at: '2026-12-06T08:30:00Z' }];
    const gh = rest(
      {
        '/issues?state=all&labels=production-red': red,
        '/commits/main': { sha: 'e'.repeat(40) },
        '/actions/workflows/production-check.yml/runs': { workflow_runs: [prodRun(701, 'e'.repeat(40), '2026-12-06T09:30:00Z'), prodRun(700, 'f'.repeat(40), '2026-12-06T09:00:00Z')] },
      },
      { 701: standIn, 700: realRun },
    );
    const got = await readRunLookups({ get: gh.get, trigger: finished('production-check.yml', 'Production check'), stored: STORED });
    // The stand-in's passing check lifts the hold, as before.
    expect(got.hold).toBeNull();
    expect(got.lastGood).toEqual({ sha: 'f'.repeat(40), at: '2026-12-06T09:00:00Z' });
    const jobCalls = gh.calls.filter((c) => JOBS.test(c));
    expect(jobCalls).toEqual([jobsPath(701), jobsPath(700)]);
  });

  test('only stand-in runs: no last good deploy', async () => {
    const gh = rest(
      {
        '/issues?state=all&labels=production-red': [],
        '/actions/workflows/production-check.yml/runs': { workflow_runs: [prodRun(701, 'e'.repeat(40), '2026-12-06T09:30:00Z')] },
      },
      { 701: standIn },
    );
    const got = await readRunLookups({ get: gh.get, trigger: finished('production-check.yml', 'Production check'), stored: STORED });
    expect(got.lastGood).toBeNull();
  });
});

test.describe('which events read the stored values again', () => {
  test('a finished Production check run, any event', () => {
    expect(refreshes(finished('production-check.yml', 'Production check'))).toEqual({ production: true, consolidation: false });
    expect(refreshes(finished('production-check.yml', 'Production check', 'workflow_dispatch'))).toEqual({ production: true, consolidation: false });
  });

  test('a finished schedule or manual Consolidation run', () => {
    expect(refreshes(finished('consolidation.yml', 'Consolidation', 'schedule'))).toEqual({ production: false, consolidation: true });
    expect(refreshes(finished('consolidation.yml', 'Consolidation', 'workflow_dispatch'))).toEqual({ production: false, consolidation: true });
    expect(refreshes(finished('consolidation.yml', 'Consolidation', 'issue_comment'))).toEqual({ production: false, consolidation: false });
  });

  test('the name stands in only when the payload has no path', () => {
    expect(refreshes({ name: 'workflow_run', event: { workflow_run: { name: 'Production check' } } }).production).toBe(true);
    expect(refreshes({ name: 'workflow_run', event: { workflow_run: { path: '.github/workflows/ci.yml', name: 'Production check' } } }).production).toBe(false);
  });

  test('nothing else', () => {
    for (const t of UNRELATED) expect(refreshes(t)).toEqual({ production: false, consolidation: false });
    expect(refreshes({ name: undefined })).toEqual({ production: false, consolidation: false });
  });
});

test.describe('the stored line', () => {
  const input = (stored?: Stored): StatusInput => ({ now: NOW, waiting: [], inFlight: [], ready: [], merged: [], failedRuns: [], consolidation: null, stored });

  test('reads back what it wrote', () => {
    const s: Stored = { ...STORED, checked: { 12: true, 3: false } };
    const text = nextBody(undefined, input(s))!;
    expect(storedOf(text)).toEqual(s);
    expect(storedLineOf(text)).toBe(storedLine(s));
    // Above the compared sections, so it never shows in them.
    expect(text.indexOf(storedLine(s))).toBeLessThan(text.indexOf('<!-- status: sections -->'));
  });

  test('missing, broken or below the sections, there is nothing stored', () => {
    expect(storedOf(undefined)).toBeNull();
    expect(storedOf('a body someone typed')).toBeNull();
    const text = nextBody(undefined, input(STORED))!;
    expect(storedOf(text.replace('"lastGood"', '"lastgood"'))).toBeNull();
    expect(storedOf(text.replace('{"lastGood"', '{lastGood'))).toBeNull();
    const moved = text.replace(`${storedLine(STORED)}\n`, '') + `\n${storedLine(STORED)}\n`;
    expect(storedOf(moved)).toBeNull();
  });

  test('the same values make no edit; new ones edit even when the sections read the same', () => {
    const text = nextBody(undefined, input(STORED))!;
    expect(nextBody(text, input(STORED))).toBeNull();
    expect(nextBody(text, input({ ...STORED, checked: { 7: true } }))).toContain('"checked":{"7":true}');
    // A body from before #458 gets the line once.
    const before = nextBody(undefined, input())!;
    expect(storedOf(before)).toBeNull();
    expect(storedOf(nextBody(before, input(STORED)))).toEqual(STORED);
  });
});

test.describe('blockers in one query (#458 decision 2)', () => {
  const tickets = Array.from({ length: 37 }, (_, i) => 100 + i);
  const node = (n: number, blockers: [number, string][] = []) => ({ number: n, blockedBy: { pageInfo: { hasNextPage: false }, nodes: blockers.map(([number, state]) => ({ number, state })) } });

  test('37 ready tickets cost one call, and no per-ticket read', async () => {
    const queries: Record<string, unknown>[] = [];
    const graphql: Graphql = async <T>(query: string, variables: Record<string, unknown>) => {
      queries.push(variables);
      expect(query).toMatch(/blockedBy\(first:100\)/);
      return { repository: { issues: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: tickets.map((n) => node(n, n === 101 ? [[90, 'OPEN'], [91, 'CLOSED']] : [])) } } } as T;
    };
    const perTicket = async (n: number): Promise<number[]> => {
      throw new Error(`read #${n} on its own`);
    };
    const got = await readBlockers({ tickets, repo: 'o/r', graphql, perTicket });
    expect(queries).toEqual([{ owner: 'o', name: 'r', label: 'ready-for-agent', after: null }]);
    expect(got.via).toBe('graphql');
    expect(got.blockers.get(101)).toEqual([90]);
    expect(got.blockers.get(100)).toEqual([]);
    expect(got.blockers.size).toBe(37);
  });

  test('no ready ticket, no call', async () => {
    let n = 0;
    const got = await readBlockers({ tickets: [], repo: 'o/r', graphql: async () => (n++, {}) as never, perTicket: async () => [] });
    expect(n).toBe(0);
    expect(got.blockers.size).toBe(0);
  });

  test('GitHub refusing the query reads each ticket as before, with a warning', async () => {
    const warnings: string[] = [];
    const read: number[] = [];
    const got = await readBlockers({
      tickets: [1, 2],
      repo: 'o/r',
      graphql: async () => {
        throw new Error("Field 'blockedBy' doesn't exist on type 'Issue'");
      },
      perTicket: async (n) => (read.push(n), n === 2 ? [1] : []),
      warn: (m) => warnings.push(m),
    });
    expect(got.via).toBe('per-ticket');
    expect(read).toEqual([1, 2]);
    expect(got.blockers.get(2)).toEqual([1]);
    expect(warnings[0]).toMatch(/^::warning::.*blockedBy/);
  });

  test('a ticket the query missed, or with more than one page of blockers, is read on its own', async () => {
    const read: number[] = [];
    const graphql: Graphql = async <T>() =>
      ({ repository: { issues: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [node(1), { number: 2, blockedBy: { pageInfo: { hasNextPage: true }, nodes: [] } }] } } }) as T;
    await readBlockers({ tickets: [1, 2, 3], repo: 'o/r', graphql, perTicket: async (n) => (read.push(n), []) });
    expect(read).toEqual([2, 3]);
  });

  test('pages through more than 100 ready tickets', async () => {
    const afters: unknown[] = [];
    const graphql: Graphql = async <T>(_q: string, v: Record<string, unknown>) => {
      afters.push(v.after);
      return { repository: { issues: { pageInfo: { hasNextPage: v.after === null, endCursor: v.after === null ? 'c1' : null }, nodes: [node(v.after === null ? 1 : 2)] } } } as T;
    };
    const got = await readBlockers({ tickets: [1, 2], repo: 'o/r', graphql, perTicket: async () => [] });
    expect(afters).toEqual([null, 'c1']);
    expect(got.blockers.size).toBe(2);
  });

  test('blockersFrom keeps open blockers only', () => {
    expect([...blockersFrom([node(5, [[1, 'OPEN'], [2, 'CLOSED'], [3, 'OPEN']]), null])]).toEqual([[5, [1, 3]]]);
  });
});

test('status.ts reads blockers and run lookups through status-reads.ts', () => {
  const src = readFileSync('.github/agents/status.ts', 'utf8');
  expect(src).toContain('readBlockers(');
  expect(src).toContain('readRunLookups(');
  expect(src).toContain('storedOf(oldBody)');
  // No API path to a run of its own (the Consolidation link is a web URL).
  expect(src).not.toMatch(/`\/actions\/runs\/\$\{/);
  expect(src).not.toMatch(/jobsPath\(/);
  expect(src).not.toMatch(/openBlockers: await openBlockers/);
});
