import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { plan, readNeededBlockers, roleWorkflow, type Ticket } from '../.github/agents/engine.ts';

// #677 (from #490, part of #432): the dispatcher made about 100 to 127 GitHub
// calls a run, nearly all of them one blocker read for every frontier
// candidate, even with every slot full. Settled: read less, same behaviour.
// The fill lists open tickets once with their labels, reads blockers only for
// frontier candidates, in the frontier's order, and stops once the slots are
// full. Which ticket starts, and when, stays exactly as before.

// ---------------------------------------------------------------------------
// A stand-in GitHub for dispatch.ts, logging every call.

interface Route {
  match: string;
  body: unknown;
}

function runFill(routes: Route[]) {
  const dir = mkdtempSync(join(tmpdir(), 'dispatcher-calls-'));
  try {
    const log = join(dir, 'calls.log');
    const summary = join(dir, 'summary.md');
    const event = join(dir, 'event.json');
    writeFileSync(log, '');
    writeFileSync(summary, '');
    writeFileSync(event, JSON.stringify({ client_payload: { kind: 'merged', ticket: null, actor: 'chesamel-bot[bot]', message: '1' }, sender: { login: 'github-actions[bot]' } }));
    const stub = join(dir, 'stub.mjs');
    writeFileSync(
      stub,
      `import { appendFileSync } from 'node:fs';
const routes = ${JSON.stringify(routes)};
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url);
  const method = init.method ?? 'GET';
  const path = url.pathname.replace('/repos/owner/repo', '') + url.search;
  appendFileSync(${JSON.stringify(log)}, JSON.stringify({ method, path }) + '\\n');
  const r = routes.find((r) => path.startsWith(r.match)) ?? { body: method === 'GET' ? [] : {} };
  return new Response(JSON.stringify(r.body), { status: 200, headers: { 'content-type': 'application/json' } });
};
`,
    );
    const res = spawnSync(process.execPath, ['--import', pathToFileURL(stub).href, resolve('.github/agents/dispatch.ts')], {
      env: { PATH: process.env.PATH ?? '', GITHUB_REPOSITORY: 'owner/repo', GITHUB_TOKEN: 'x', GITHUB_EVENT_PATH: event, GITHUB_STEP_SUMMARY: summary, STEP: 'fill', DRY_RUN: '1' },
      encoding: 'utf8',
    });
    const calls = readFileSync(log, 'utf8')
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l) as { method: string; path: string });
    return { status: res.status, out: `${res.stdout}${res.stderr}`, calls, summary: readFileSync(summary, 'utf8') };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const BOT = 'chesamel-bot[bot]';
const issue = (number: number, labels: string[]) => ({ number, title: `T${number}`, state: 'open', user: { login: BOT }, body: '', labels: labels.map((name) => ({ name })) });
const WORKFLOWS = ['developer', 'designer', 'content-writer', 'harness-developer', 'coordinator'].map((r) => ({ path: `.github/workflows/${roleWorkflow(r)}`, state: 'active' }));

/**
 * The sample run (#490's busy evening): 2 Site tickets in flight, none in the
 * Harness lane; 40 `ready-for-agent` Site tickets (#100 to #139) of which only
 * #110 is unblocked, 10 Harness tickets (#200 to #209) of which only #201 is
 * unblocked, plus parked, needs-info and other open issues and pull requests.
 */
function sample(o: { siteFlying?: number; harnessFlying?: number } = {}) {
  const open = [
    ...Array.from({ length: o.siteFlying ?? 2 }, (_, i) => issue(10 + i, ['role:developer', 'in-progress', 'ready-for-agent'])),
    ...Array.from({ length: o.harnessFlying ?? 0 }, (_, i) => issue(20 + i, ['role:harness-developer', 'in-progress', 'ready-for-agent'])),
    ...Array.from({ length: 40 }, (_, i) => issue(100 + i, ['role:developer', 'ready-for-agent'])),
    ...Array.from({ length: 10 }, (_, i) => issue(200 + i, ['role:harness-developer', 'ready-for-agent'])),
    ...Array.from({ length: 10 }, (_, i) => issue(300 + i, ['role:harness-developer', 'ready-for-agent', 'parked', 'priority:low'])),
    ...Array.from({ length: 10 }, (_, i) => issue(400 + i, ['role:designer', 'ready-for-agent', 'needs-info'])),
    ...Array.from({ length: 10 }, (_, i) => issue(500 + i, ['needs-triage'])),
    ...Array.from({ length: 5 }, (_, i) => ({ ...issue(600 + i, ['agent-pr']), pull_request: {} })),
  ];
  const unblocked = new Set([110, 201]);
  return [
    { match: '/actions/workflows?', body: { workflows: WORKFLOWS } },
    { match: '/issues?state=all&labels=production-red', body: [] },
    { match: '/issues?state=open&labels=paused', body: [] },
    { match: '/issues?state=open&per_page=100&page=1', body: open },
    ...open.map((i) => ({ match: `/issues/${i.number}/dependencies/blocked_by`, body: unblocked.has(i.number) ? [] : [{ number: 1, state: 'open' }] })),
    // #962: a ticket about to start has its parent read, for the Slack chain; none here is a Slack request's.
    ...open.map((i) => ({ match: `/issues/${i.number}/parent`, body: issue(1, ['change-request']) })),
  ];
}

const blockerReads = (calls: { path: string }[]) => calls.filter((c) => c.path.includes('/dependencies/blocked_by')).map((c) => Number(c.path.match(/^\/issues\/(\d+)\//)?.[1]));

test.describe('a sample run counts its calls (#677)', () => {
  test("the busy evening's fill: 33 calls, not 55, starting the same tickets", () => {
    const r = runFill(sample());
    expect(r.status, r.out).toBe(0);
    // Before #677: the workflows, the hold, the pause, the ready and in-progress listings, and one blocker read for each of the 50 candidates (55 in all, whether or not a slot was free).
    // #1250: the Harness lane has 3 slots, so after #201 it still has 2 free and reads every Harness candidate (#200 to #209).
    expect(blockerReads(r.calls)).toEqual([...Array.from({ length: 11 }, (_, i) => 100 + i), ...Array.from({ length: 10 }, (_, i) => 200 + i)]);
    expect(r.calls.filter((c) => c.path.startsWith('/issues?state=open&per_page'))).toHaveLength(1);
    // #962: plus one parent read for each of the 2 tickets it starts (the Slack chain).
    // #1290: plus the canary hold, read only because something would start: the newest commit on main
    // touching each of its 6 folders (none here, so no compare and no check runs).
    expect(r.summary).toContain('This run: 33 GitHub calls (REST 33, GraphQL 0)');
    expect(r.calls.filter((c) => c.path.startsWith('/commits?sha=main&path='))).toHaveLength(6);
    expect(r.out).toContain('(dry run) would start role-developer.yml {"ticket":"110","mode":"build"}');
    expect(r.out).toContain('(dry run) would start role-harness-developer.yml {"ticket":"201","mode":"build"}');
    expect(r.calls.filter((c) => c.method !== 'GET')).toEqual([]);
  });

  test('every slot full: no blocker is read, and nothing starts', () => {
    const r = runFill(sample({ siteFlying: 3, harnessFlying: 3 }));
    expect(r.status, r.out).toBe(0);
    expect(blockerReads(r.calls)).toEqual([]);
    expect(r.summary).toContain('This run: 4 GitHub calls');
    expect(r.out).toContain('Nothing to start');
  });

  test('one lane full: only the other lane is read', () => {
    const r = runFill(sample({ siteFlying: 3 }));
    expect(r.status, r.out).toBe(0);
    expect(blockerReads(r.calls)).toEqual(Array.from({ length: 10 }, (_, i) => 200 + i));
    expect(r.out).toContain('would start role-harness-developer.yml {"ticket":"201","mode":"build"}');
    expect(r.out).not.toContain('would start role-developer.yml');
  });
});

// ---------------------------------------------------------------------------
// Same behaviour: plan() on the needed reads starts what it starts on every read.

/** A small seeded generator, so a failure always reproduces. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const pick = <T>(r: () => number, xs: readonly T[]) => xs[Math.floor(r() * xs.length)];

function scenario(seed: number) {
  const r = rng(seed);
  const roles = [['role:developer'], ['role:designer'], ['role:harness-developer'], ['role:coordinator'], ['role:seo-specialist'], ['role:content-writer'], [], ['role:developer', 'role:designer']];
  const extras = [[], [], [], ['priority:high'], ['priority:low'], ['priority:medium'], ['stale'], ['parked', 'priority:low'], ['needs-info'], ['needs-human']];
  const tickets: Ticket[] = [];
  const blockers = new Map<number, number[]>();
  const count = 1 + Math.floor(r() * 30);
  for (let n = 1; n <= count; n++) {
    const labels = [...pick(r, roles), ...pick(r, extras)];
    if (r() < 0.8) labels.push('ready-for-agent');
    if (r() < 0.2) labels.push('in-progress');
    tickets.push({ number: n, open: true, author: r() < 0.9 ? BOT : 'someone', labels, openBlockers: [] });
    blockers.set(n, r() < 0.5 ? [1000 + n] : []);
  }
  // No seo-specialist workflow, so its tickets are skipped as before.
  const workflows = new Set(['developer', 'designer', 'harness-developer', 'coordinator', 'content-writer'].map(roleWorkflow));
  const preferred = r() < 0.3 ? 1 + Math.floor(r() * count) : null;
  return { tickets, blockers, workflows, preferred };
}

test('readNeededBlockers: plan() starts the same tickets as with every blocker read (500 seeded scenarios)', async () => {
  for (let seed = 1; seed <= 500; seed++) {
    const { tickets, blockers, workflows, preferred } = scenario(seed);
    const full = tickets.map((t) => ({ ...t, labels: [...t.labels], openBlockers: blockers.get(t.number)! }));
    const reads: number[] = [];
    const needed = await readNeededBlockers(
      tickets.map((t) => ({ ...t, labels: [...t.labels] })),
      workflows,
      preferred,
      async (n) => {
        reads.push(n);
        return blockers.get(n)!;
      },
    );
    const before = plan(full, workflows, preferred);
    const after = plan(needed, workflows, preferred);
    expect(after.start, `seed ${seed}`).toEqual(before.start);
    expect(after.inFlight, `seed ${seed}`).toEqual(before.inFlight);
    expect(new Set(reads).size, `seed ${seed}: each read at most once`).toBe(reads.length);
  }
});

test('readNeededBlockers reads in the frontier order, a preferred ticket first, and never past a full lane', async () => {
  const t = (number: number, labels: string[]): Ticket => ({ number, open: true, author: BOT, labels: ['ready-for-agent', ...labels], openBlockers: [] });
  const tickets = [t(1, ['role:developer', 'in-progress']), t(2, ['role:developer', 'in-progress']), t(5, ['role:developer']), t(4, ['role:developer', 'priority:low']), t(3, ['role:developer', 'priority:high']), t(6, ['role:coordinator']), t(7, ['role:developer'])];
  const workflows = new Set(['developer', 'coordinator'].map(roleWorkflow));
  const reads: number[] = [];
  await readNeededBlockers(tickets, workflows, 7, async (n) => {
    reads.push(n);
    return n === 7 || n === 3 ? [99] : [];
  });
  // 7 (preferred, blocked), 3 (high, blocked), 5 (unblocked: the one free Site slot is taken); 4 is never read, nor the Coordinator's 6.
  expect(reads).toEqual([7, 3, 5]);
});
