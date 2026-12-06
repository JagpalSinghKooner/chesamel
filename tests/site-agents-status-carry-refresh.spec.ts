import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { readRunLookups, readSeen, type Get } from '../.github/agents/status-reads.ts';
import { carryForward, nextBody, storedOf, type Seen, type StatusInput, type Stored, type Trigger } from '../.github/agents/status-rules.ts';
import { CHECK_JOB, PAGES_STEP } from '../.github/agents/production-rules.ts';

// #528: status.yml's `status-issue` concurrency keeps only the newest pending
// run, so a run woken by a finished Production check or Consolidation run
// could be dropped for a later label's run, and the stored values (#458)
// stayed stale until the next such run. Now every status run lists each
// source's newest finished runs (3 calls) and reads a value again when one is
// new to the stored line: the replacing run carries the refresh forward.

const JOBS = /^\/actions\/runs\/\d+\/jobs/;
const SEEN_LISTS = /status=completed/;

const pagesPassed = { jobs: [{ name: CHECK_JOB, conclusion: 'success', steps: [{ name: PAGES_STEP, conclusion: 'success' }] }] };
const applied = { jobs: [{ name: 'Apply', conclusion: 'success' }] };

const prod = (id: number, sha: string, at: string, attempt = 1) => ({ id, run_attempt: attempt, head_sha: sha, conclusion: 'success', event: 'push', created_at: at, updated_at: at });
const cons = (id: number, event: string, at: string, attempt = 1) => ({ id, run_attempt: attempt, event, created_at: at });

/**
 * A repository after a merge: production check 700 (newest, good) and 600
 * (older, good); Consolidation applied in schedule run 950 and earlier 800.
 * Each path's answer, and every call, recorded.
 */
function repo(o: { production?: ReturnType<typeof prod>[]; schedule?: ReturnType<typeof cons>[]; dispatch?: ReturnType<typeof cons>[] } = {}) {
  const production = o.production ?? [prod(700, 'c'.repeat(40), '2026-12-06T09:00:00Z'), prod(600, 'b'.repeat(40), '2026-12-06T08:00:00Z')];
  const schedule = o.schedule ?? [cons(950, 'schedule', '2026-12-06T06:07:00Z'), cons(800, 'schedule', '2026-12-01T06:07:00Z')];
  const dispatch = o.dispatch ?? [];
  const jobs: Record<number, unknown> = { 700: pagesPassed, 600: pagesPassed, 950: applied, 960: applied, 800: applied };
  const routes: [string, unknown][] = [
    ['/issues?state=all&labels=production-red', []],
    ['/actions/workflows/production-check.yml/runs', { workflow_runs: production }],
    ['/actions/workflows/consolidation.yml/runs?event=schedule', { workflow_runs: schedule }],
    ['/actions/workflows/consolidation.yml/runs?event=workflow_dispatch', { workflow_runs: dispatch }],
  ];
  const calls: string[] = [];
  const get: Get = async <T>(path: string) => {
    calls.push(path);
    const m = path.match(/^\/actions\/runs\/(\d+)\/jobs/);
    if (m) {
      if (!(Number(m[1]) in jobs)) throw new Error(`no jobs for ${path}`);
      return jobs[Number(m[1])] as T;
    }
    const hit = routes.find(([k]) => path.startsWith(k));
    if (!hit) throw new Error(`unexpected ${path}`);
    return hit[1] as T;
  };
  return { get, calls };
}

/** What the last status run stored: production's 600 and Consolidation's 800, both covered. */
const BEFORE: Stored = {
  lastGood: { sha: 'b'.repeat(40), at: '2026-12-06T08:00:00Z' },
  consolidation: { id: 800, at: '2026-12-01T06:07:00Z' },
  checked: { 600: true },
  seen: { production: ['600.1'], consolidation: ['800.1'] },
};

const label: Trigger = { name: 'issues', event: { label: { name: 'ready-for-agent' }, issue: { labels: [] } } };
const woken = (path: string, name: string, id: number, event = 'push', attempt = 1): Trigger => ({
  name: 'workflow_run',
  event: { workflow_run: { path: `.github/workflows/${path}`, name, event, id, run_attempt: attempt } },
});

/** One status run, as status.ts does it: list the newest runs, decide, then read. */
async function statusRun(gh: ReturnType<typeof repo>, trigger: Trigger, stored: Stored | null) {
  const carry = carryForward({ stored, trigger, latest: await readSeen(gh.get) });
  return readRunLookups({ get: gh.get, trigger, stored, carry });
}

test.describe('a run that replaced a dropped one carries its refresh forward (#528)', () => {
  test('a label run that replaced the dropped Production-check run reads production again', async () => {
    // Production check 700 finished; its status run was dropped for this label's.
    const gh = repo({ schedule: [cons(800, 'schedule', '2026-12-01T06:07:00Z')] });
    const got = await statusRun(gh, label, BEFORE);
    expect(got.read).toEqual({ production: true, consolidation: false });
    expect(got.lastGood).toEqual({ sha: 'c'.repeat(40), at: '2026-12-06T09:00:00Z' });
    expect(got.stored.seen).toEqual({ production: ['600.1', '700.1'], consolidation: ['800.1'] });
    // The run after it, woken by anything, reads nothing again.
    const next = repo({ schedule: [cons(800, 'schedule', '2026-12-01T06:07:00Z')] });
    const after = await statusRun(next, label, got.stored);
    expect(after.read).toEqual({ production: false, consolidation: false });
    expect(next.calls.filter((c) => JOBS.test(c))).toEqual([]);
  });

  test('a label run that replaced the dropped Consolidation run reads Consolidation again', async () => {
    const gh = repo({ production: [prod(600, 'b'.repeat(40), '2026-12-06T08:00:00Z')] });
    const got = await statusRun(gh, label, BEFORE);
    expect(got.read).toEqual({ production: false, consolidation: true });
    expect(got.consolidation).toEqual({ id: 950, at: '2026-12-06T06:07:00Z' });
    expect(got.stored.seen?.consolidation).toEqual(['800.1', '950.1']);
  });

  test('a manual Consolidation run counts; an issue-comment one is never listed', async () => {
    const gh = repo({ production: [prod(600, 'b'.repeat(40), '2026-12-06T08:00:00Z')], schedule: [cons(800, 'schedule', '2026-12-01T06:07:00Z')], dispatch: [cons(960, 'workflow_dispatch', '2026-12-06T07:00:00Z')] });
    const got = await statusRun(gh, label, BEFORE);
    expect(got.read.consolidation).toBe(true);
    expect(gh.calls.filter((c) => c.includes('event=issue_comment'))).toEqual([]);
  });

  test('a re-run of a covered run is new: its attempt changed', async () => {
    const gh = repo({ production: [prod(600, 'b'.repeat(40), '2026-12-06T08:30:00Z', 2)], schedule: [cons(800, 'schedule', '2026-12-01T06:07:00Z')] });
    const got = await statusRun(gh, label, BEFORE);
    expect(got.read).toEqual({ production: true, consolidation: false });
  });

  test('no dropped run: nothing new, nothing read again', async () => {
    const gh = repo({ production: [prod(600, 'b'.repeat(40), '2026-12-06T08:00:00Z')], schedule: [cons(800, 'schedule', '2026-12-01T06:07:00Z')] });
    const got = await statusRun(gh, label, BEFORE);
    expect(got.read).toEqual({ production: false, consolidation: false });
    expect(got.lastGood).toEqual(BEFORE.lastGood);
    expect(got.consolidation).toEqual(BEFORE.consolidation);
    expect(gh.calls.filter((c) => JOBS.test(c))).toEqual([]);
    // Same values, same line: no edit (Q116).
    const input = (stored: Stored): StatusInput => ({ now: '2026-12-06T10:00:00Z', waiting: [], inFlight: [], ready: [], merged: [], failedRuns: [], consolidation: null, stored });
    const text = nextBody(undefined, input(BEFORE))!;
    expect(nextBody(text, input(got.stored))).toBeNull();
  });

  test('the run a Production check woke, already covered by an earlier status run, reads nothing again', async () => {
    const covered: Stored = { ...BEFORE, seen: { production: ['600.1', '700.1'], consolidation: ['800.1'] } };
    const gh = repo({ schedule: [cons(800, 'schedule', '2026-12-01T06:07:00Z')] });
    const got = await statusRun(gh, woken('production-check.yml', 'Production check', 700), covered);
    expect(got.read).toEqual({ production: false, consolidation: false });
  });

  test('the woken run reads again when the list does not show its run yet', async () => {
    const gh = repo({ production: [prod(600, 'b'.repeat(40), '2026-12-06T08:00:00Z')], schedule: [cons(800, 'schedule', '2026-12-01T06:07:00Z')] });
    const got = await statusRun(gh, woken('production-check.yml', 'Production check', 700), BEFORE);
    expect(got.read.production).toBe(true);
    // Kept, so the next run doesn't read it a second time when the list catches up.
    expect(got.stored.seen?.production).toEqual(['600.1', '700.1']);
  });

  test('a body from before #528 (no seen) reads both once, then stores what it saw', async () => {
    const { seen: _, ...old } = BEFORE;
    const gh = repo();
    const got = await statusRun(gh, label, old);
    expect(got.read).toEqual({ production: true, consolidation: true });
    expect(got.stored.seen).toEqual({ production: ['600.1', '700.1'], consolidation: ['800.1', '950.1'] });
  });
});

test.describe('the calls it costs (#528)', () => {
  test('3 extra calls a run, whatever woke it, and only these', async () => {
    for (const trigger of [label, woken('ci.yml', 'CI', 1, 'pull_request'), { name: 'workflow_dispatch', event: {} } as Trigger]) {
      const gh = repo({ production: [prod(600, 'b'.repeat(40), '2026-12-06T08:00:00Z')], schedule: [cons(800, 'schedule', '2026-12-01T06:07:00Z')] });
      await statusRun(gh, trigger, BEFORE);
      expect(gh.calls.filter((c) => SEEN_LISTS.test(c))).toEqual([
        '/actions/workflows/production-check.yml/runs?status=completed&per_page=20',
        '/actions/workflows/consolidation.yml/runs?event=schedule&status=completed&per_page=5',
        '/actions/workflows/consolidation.yml/runs?event=workflow_dispatch&status=completed&per_page=5',
      ]);
      // Besides the hold's red-issue list (#458's one call), nothing else.
      expect(gh.calls).toHaveLength(4);
    }
  });

  test('the lists are read before any refresh read', async () => {
    const gh = repo({ schedule: [cons(800, 'schedule', '2026-12-01T06:07:00Z')] });
    await statusRun(gh, label, BEFORE);
    const lastList = Math.max(...gh.calls.map((c, i) => (SEEN_LISTS.test(c) ? i : -1)));
    const firstRefresh = gh.calls.findIndex((c) => JOBS.test(c) || c.includes('status=success'));
    expect(firstRefresh).toBeGreaterThan(lastList);
  });
});

test.describe('the stored seen line (#528)', () => {
  const input = (stored?: Stored): StatusInput => ({ now: '2026-12-06T10:00:00Z', waiting: [], inFlight: [], ready: [], merged: [], failedRuns: [], consolidation: null, stored });

  test('reads back what it wrote, in run order', () => {
    const s: Stored = { ...BEFORE, seen: { production: ['700.1', '600.2', '600.10'], consolidation: [] } };
    const back = storedOf(nextBody(undefined, input(s)));
    expect(back?.seen).toEqual({ production: ['600.2', '600.10', '700.1'], consolidation: [] } satisfies Seen);
  });

  test('a broken seen is left out, so the next run reads both once', () => {
    const text = nextBody(undefined, input(BEFORE))!;
    expect(storedOf(text.replace('"600.1"', '"x"'))?.seen).toBeUndefined();
    expect(storedOf(text.replace('"600.1"', '"x"'))?.lastGood).toEqual(BEFORE.lastGood);
  });
});

test('status.ts lists the newest runs and carries the refresh forward', () => {
  const src = readFileSync('.github/agents/status.ts', 'utf8');
  expect(src).toMatch(/carryForward\(\{[^}]*latest: await readSeen\(/);
  expect(src).toMatch(/readRunLookups\(\{[^}]*carry \}\)/);
});

test('status.yml keeps one pending run and gains no event (no new Actions policy, #264)', () => {
  const yml = readFileSync('.github/workflows/status.yml', 'utf8');
  expect(yml).toContain('group: status-issue');
  expect(yml).toContain('cancel-in-progress: false');
  const policies = JSON.parse(readFileSync('.github/actions-policies.json', 'utf8'));
  expect(JSON.stringify(policies)).toContain('status.yml');
});
