import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  CHECK_JOB,
  PAGES_STEP,
  deployVerdict,
  findLastGood,
  jobsPath,
  lastGood,
  pagesChecked,
  realDeploy,
  type Job,
  type Run,
} from '../.github/agents/production-rules';
import {
  CHECK_JOB as HOLD_CHECK_JOB,
  PAGES_STEP as HOLD_PAGES_STEP,
  jobsPath as holdJobsPath,
  liftCandidates,
  liftedBy,
  pagesChecked as holdPagesChecked,
  productionHold,
  readCheckedHoldInput,
  readHold,
  type CheckRun,
  type RedIssue,
} from '../.github/policy/hold';

// #292: a production check whose Cloudflare Pages deploy never goes green,
// on a commit main has moved past, is superseded: it skips its page steps and
// isn't red ("Skipped: superseded by <sha>"). It ends green, so it must never
// count as a checked deploy: not the rollback's last good deploy, not the
// status issue's last good line, not a pass that lifts the hold.

// The evidence (run 47183661639): c51faca's Cloudflare Pages check stayed
// in_progress, and main moved on to 655c2bc (compare c51faca...main: ahead).
const OLD = 'c51faca1d0a4bbf217131b2d71347eb0ea3ddf8b';
const HEAD = '655c2bc0000000000000000000000000000000000';
const TIMEOUT = `Cloudflare Pages wasn't green on ${OLD} within 20 minutes`;

const w = readFileSync('.github/workflows/production-check.yml', 'utf8');
const job = (name: string) => {
  const start = w.indexOf(`\n  ${name}:\n`);
  const next = w.slice(start + 1).search(/\n {2}[a-z-]+:\n/);
  return next === -1 ? w.slice(start) : w.slice(start, start + 1 + next);
};
const step = (from: string) => {
  const check = job('check');
  const start = check.indexOf(from);
  const next = check.indexOf('\n      - ', start + 1);
  return next === -1 ? check.slice(start) : check.slice(start, next);
};

// The decision

test('deployVerdict: main moved past the commit, so the run is superseded by main head', () => {
  const v = deployVerdict({ sha: OLD, head: HEAD, compare: 'ahead', why: TIMEOUT });
  expect(v.superseded).toBe(true);
  if (!v.superseded) return;
  expect(v.head).toBe(HEAD);
  expect(v.notice).toBe('Skipped: superseded by 655c2bc');
  expect(v.summary).toContain('**Skipped: superseded by 655c2bc.**');
  expect(v.summary).toContain(TIMEOUT);
  expect(v.summary).toContain('never counts as the last good deploy');
});

test('deployVerdict: a deploy that ended cancelled or skipped is superseded too, once main moved past', () => {
  for (const c of ['cancelled', 'skipped', 'failure']) {
    const why = `Cloudflare Pages ended ${c} on ${OLD}, so production still serves the deploy before it. Nothing was checked or rolled back.`;
    expect(deployVerdict({ sha: OLD, head: HEAD, compare: 'ahead', why }).superseded).toBe(true);
  }
});

test("deployVerdict: on main's head, or when main hasn't moved past, it stays red as before", () => {
  // The run is main's head: unchanged, red.
  expect(deployVerdict({ sha: OLD, head: OLD, compare: 'identical', why: TIMEOUT })).toEqual({ superseded: false, error: TIMEOUT });
  // main doesn't contain the commit (a force-push or an unrelated head).
  for (const compare of ['behind', 'diverged', 'identical', '']) {
    expect(deployVerdict({ sha: OLD, head: HEAD, compare, why: TIMEOUT })).toEqual({ superseded: false, error: TIMEOUT });
  }
  // main's head couldn't be read: red, never a guess.
  expect(deployVerdict({ sha: OLD, head: '', compare: '', why: TIMEOUT })).toEqual({ superseded: false, error: TIMEOUT });
});

const script = (env: Record<string, string>) => {
  const dir = mkdtempSync(join(tmpdir(), 'superseded-'));
  const output = join(dir, 'output');
  const summary = join(dir, 'summary.md');
  try {
    let stdout = '';
    let status = 0;
    try {
      stdout = execFileSync('node', ['.github/agents/production-superseded.ts'], {
        env: { PATH: process.env.PATH ?? '', GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: summary, ...env },
        encoding: 'utf8',
      });
    } catch (err) {
      const e = err as { status: number; stdout: string };
      status = e.status;
      stdout = e.stdout;
    }
    const read = (f: string) => {
      try {
        return readFileSync(f, 'utf8');
      } catch {
        return '';
      }
    };
    return { status, stdout, output: read(output), summary: read(summary) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

test('production-superseded.ts: superseded ends 0 with a notice, the summary and superseded=true', () => {
  const r = script({ SHA: OLD, MAIN_HEAD: HEAD, COMPARE: 'ahead', WHY: TIMEOUT });
  expect(r.status).toBe(0);
  expect(r.output).toBe('superseded=true\n');
  expect(r.stdout).toContain('::notice::Skipped: superseded by 655c2bc');
  expect(r.summary).toContain('Skipped: superseded by 655c2bc');
});

test('production-superseded.ts: not superseded fails with the reason, as before #292', () => {
  const r = script({ SHA: OLD, MAIN_HEAD: OLD, COMPARE: 'identical', WHY: TIMEOUT });
  expect(r.status).toBe(1);
  expect(r.output).toBe('superseded=false\n');
  expect(r.stdout).toContain(`::error::${TIMEOUT}`);
  expect(r.summary).toBe('');
});

// The workflow

test('production-check.yml: the wait step hands a deploy that never went green to production-superseded.ts', () => {
  const wait = step("- name: Wait for main's Cloudflare Pages deploy");
  expect(wait).toContain('id: deploy');
  expect(wait).toContain("if: github.event_name == 'push'");
  expect(wait).toContain('check_name=Cloudflare%20Pages');
  // Both ways the deploy fails to go green reach the decision, never exit 1 directly.
  expect(wait).toContain('break; fi');
  expect(wait).toContain("Cloudflare Pages wasn't green on $GITHUB_SHA within 20 minutes");
  expect(wait).not.toMatch(/exit 1/);
  expect(wait).toContain('repos/$GITHUB_REPOSITORY/commits/main');
  expect(wait).toContain('repos/$GITHUB_REPOSITORY/compare/$GITHUB_SHA...$head');
  expect(wait).toContain('SHA="$GITHUB_SHA" MAIN_HEAD="$head" COMPARE="$compare" WHY="$why" node .github/agents/production-superseded.ts');
});

test('production-check.yml: a superseded run skips npm, Chromium and the page check; the job hands on superseded', () => {
  const skip = "if: steps.deploy.outputs.superseded != 'true'";
  expect(step('- if: steps.deploy.outputs.superseded')).toContain('run: npm ci');
  expect(step('- name: Install Chromium (up to 3 tries)')).toContain(skip);
  expect(step('- name: Load every page, retrying failures once')).toContain(skip);
  expect(job('check')).toContain('superseded: ${{ steps.deploy.outputs.superseded }}');
  // red stays empty, so the rollback job (which asks for red == 'true') never runs.
  expect(job('rollback')).toMatch(/^ {4}if: .*needs\.check\.outputs\.red == 'true'/m);
  // The green job tells production-red.ts, which then comments nothing.
  expect(job('green')).toContain('SUPERSEDED: ${{ needs.check.outputs.superseded }}');
});

test('production-check.yml: the job and step pagesChecked() reads keep their names', () => {
  expect(job('check')).toContain(`name: ${CHECK_JOB}\n`);
  expect(job('check')).toContain(`- name: ${PAGES_STEP}\n`);
  expect(HOLD_CHECK_JOB).toBe(CHECK_JOB);
  expect(HOLD_PAGES_STEP).toBe(PAGES_STEP);
  expect(holdJobsPath(7)).toBe(jobsPath(7));
});

test('production-red.ts: a superseded run tells an open production-red issue nothing, before any network call', () => {
  const out = execFileSync('node', ['.github/agents/production-red.ts'], {
    env: { PATH: process.env.PATH ?? '', GITHUB_TOKEN: 'none', GITHUB_REPOSITORY: 'example/none', GITHUB_EVENT_NAME: 'push', MODE: 'green', SHA: OLD, RUN_URL: 'https://example.invalid/run', SUPERSEDED: 'true' },
    encoding: 'utf8',
  });
  expect(out).toContain('This run was superseded by a newer merge and loaded no page: no comment');
});

// Never a checked deploy

const steps = (pages: string) => [
  { name: 'Which deploy', conclusion: 'success' },
  { name: "Wait for main's Cloudflare Pages deploy", conclusion: 'success' },
  { name: 'Run npm ci', conclusion: pages === 'success' ? 'success' : 'skipped' },
  { name: PAGES_STEP, conclusion: pages },
];
/** The jobs API's answer for a run: the check job, and the rollback and green jobs. */
const jobs = (pages: string, conclusion = 'success'): Job[] => [
  { name: CHECK_JOB, conclusion, steps: steps(pages) },
  { name: 'Roll back and open production-red', conclusion: 'skipped', steps: [] },
  { name: 'Tell the open production-red issue', conclusion: 'skipped', steps: [] },
];
const SUPERSEDED = jobs('skipped');
const CHECKED = jobs('success');

test('pagesChecked: only a run whose page step passed loaded the pages', () => {
  for (const check of [pagesChecked, holdPagesChecked]) {
    expect(check(CHECKED)).toBe(true);
    expect(check(SUPERSEDED)).toBe(false);
    expect(check(jobs('failure', 'failure'))).toBe(false);
    expect(check([])).toBe(false);
    // A step with the same name in another job doesn't count.
    expect(check([{ name: 'Something else', conclusion: 'success', steps: steps('success') }])).toBe(false);
  }
});

const run = (id: number, head_sha: string, created_at: string, over: Partial<Run> = {}): Run => ({ id, head_sha, conclusion: 'success', event: 'push', created_at, ...over });

test('rollback: a superseded run is never the last good deploy', async () => {
  const runs = [run(1, 'older', '2026-12-03T18:00:00Z'), run(2, OLD, '2026-12-03T19:19:11Z'), run(3, 'broke', '2026-12-03T19:30:00Z')];
  const answers: Record<number, Job[]> = { 1: CHECKED, 2: SUPERSEDED };
  const read: number[] = [];
  const good = await findLastGood(runs, 'broke', async (r) => {
    read.push(r.id!);
    return pagesChecked(answers[r.id!]);
  });
  expect(good?.head_sha).toBe('older');
  // Newest first, stopping at the first checked run.
  expect(read).toEqual([2, 1]);
  // Marked, the sync rule agrees.
  expect(lastGood([{ ...runs[0], checked: true }, { ...runs[1], checked: false }, runs[2]], 'broke')).toBe('older');
  // Only superseded runs: nothing known good.
  expect(await findLastGood([runs[1]], 'broke', async () => false)).toBeNull();
});

test("status: the last good line skips a superseded run (findLastGood with no failed commit)", async () => {
  const runs = [run(1, 'older', '2026-12-03T18:00:00Z'), run(2, OLD, '2026-12-03T19:19:11Z')];
  const good = await findLastGood(runs, '', async (r) => pagesChecked(r.id === 2 ? SUPERSEDED : CHECKED));
  expect(good?.head_sha).toBe('older');
});

test('rollback and status read the jobs through findLastGood and pagesChecked', () => {
  const rollback = readFileSync('.github/agents/production-rollback.ts', 'utf8');
  expect(rollback).toContain('await findLastGood(');
  // #1089: realDeploy() is pagesChecked() that also skips a stand-in run (tests/site-agents-main-stand-in.spec.ts).
  expect(rollback).toContain('realDeploy((await api<{ jobs: Job[] }>(jobsPath(r.id))).jobs)');
  expect(realDeploy(SUPERSEDED)).toBe(false);
  expect(realDeploy(CHECKED)).toBe(true);
  // #458: status.ts reads it through status-reads.ts, each run's jobs read once.
  const status = readFileSync('.github/agents/status-reads.ts', 'utf8');
  expect(status).toContain('await findLastGood(');
  expect(status).toContain('const jobs = (await o.get<{ jobs?: Job[] }>(jobsPath(id))).jobs ?? [];');
  expect(status).toContain('known[id] = pagesChecked(jobs);');
  // #1103: the last good line reads realDeploy(), as the rollback does (tests/site-agents-status-reads.spec.ts).
  expect(status).toContain('real[id] = realDeploy(jobs);');
  expect(status).toContain("findLastGood(runs, '', (r) => deployed(r.id))");
});

// The hold (#218, #255)

const CLOSED = '2026-12-03T19:00:00Z';
const red = (over: Partial<RedIssue> = {}): RedIssue => ({ number: 300, state: 'closed', created_at: '2026-12-03T18:30:00Z', closed_at: CLOSED, ...over });
const check = (id: number, head_sha: string, created_at: string, over: Partial<CheckRun> = {}): CheckRun => ({
  id,
  head_sha,
  conclusion: 'success',
  event: 'push',
  created_at,
  run_started_at: created_at,
  ...over,
});

test('hold: a superseded pass after the close never lifts it; a checked one does', () => {
  const superseded = check(11, OLD, '2026-12-03T19:19:11Z', { checked: false });
  const running = check(12, HEAD, '2026-12-03T19:25:00Z', { conclusion: null });
  const held = productionHold({ issues: [red()], runs: [superseded, running], head: HEAD });
  expect(held).toEqual({ issue: 300, open: false, sha: HEAD });
  expect(liftedBy({ issues: [red()], runs: [superseded, running], head: HEAD }, superseded.id)).toBe(false);
  // Unmarked (as before #292) a green run still counts, so older inputs are unchanged.
  expect(productionHold({ issues: [red()], runs: [{ ...superseded, checked: undefined }, running], head: HEAD })).toBeNull();
  // main's head passes, loading the pages: that lifts it.
  const passed = check(12, HEAD, '2026-12-03T19:25:00Z', { checked: true });
  expect(productionHold({ issues: [red()], runs: [superseded, passed], head: HEAD })).toBeNull();
  expect(liftedBy({ issues: [red()], runs: [superseded, passed], head: HEAD }, passed.id)).toBe(true);
});

test('liftCandidates: only the newest passing run per head the hold reads, none while an issue is open or none ever was', () => {
  const runs = [check(1, 'before', '2026-12-03T18:50:00Z'), check(2, OLD, '2026-12-03T19:19:11Z'), check(3, HEAD, '2026-12-03T19:25:00Z', { conclusion: 'failure' })];
  expect(liftCandidates({ issues: [red()], runs, head: HEAD }).map((r) => r.id)).toEqual([1, 2]);
  expect(liftCandidates({ issues: [red({ state: 'open', closed_at: null })], runs, head: HEAD })).toEqual([]);
  expect(liftCandidates({ issues: [], runs, head: HEAD })).toEqual([]);
});

const getter = (jobsFor: Record<number, Job[]>, runs: CheckRun[], calls: string[]) =>
  (async (path: string) => {
    calls.push(path);
    if (path.startsWith('/issues')) return [red()];
    if (path === '/commits/main') return { sha: HEAD };
    if (path.startsWith('/actions/workflows/')) return { workflow_runs: runs.map((r) => ({ ...r })) };
    const id = Number(path.match(/^\/actions\/runs\/(\d+)\/jobs/)?.[1]);
    return { jobs: jobsFor[id] };
  }) as <T>(path: string) => Promise<T>;

test('readCheckedHoldInput: reads only the candidates’ jobs and marks a superseded run unchecked', async () => {
  const runs = [check(21, OLD, '2026-12-03T19:19:11Z'), check(22, HEAD, '2026-12-03T19:25:00Z', { conclusion: null })];
  const calls: string[] = [];
  const input = await readCheckedHoldInput(getter({ 21: SUPERSEDED }, runs, calls));
  expect(calls.slice(3)).toEqual([holdJobsPath(21)]);
  expect(input.runs.find((r) => r.id === 21)?.checked).toBe(false);
  expect(productionHold(input)).toEqual({ issue: 300, open: false, sha: HEAD });
  // readHold, which the dispatcher, the Policy check and the status issue call, reads the same.
  expect(await readHold(getter({ 21: SUPERSEDED }, runs, []))).toEqual({ issue: 300, open: false, sha: HEAD });
  expect(await readHold(getter({ 21: CHECKED }, runs, []))).toBeNull();
});

test('hold-run.ts (production-hold.yml) reads the checked input', () => {
  const src = readFileSync('.github/policy/hold-run.ts', 'utf8');
  expect(src.match(/readCheckedHoldInput\(get\)/g)).toHaveLength(2);
  expect(src).not.toContain('readHoldInput(');
});
