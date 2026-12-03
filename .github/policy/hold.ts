// What holds while production is broken (#175, #218, ADR-0010 decision 7):
// the one rule the dispatcher (dispatch.ts), the `Policy check` (run.ts),
// the status issue (status.ts) and production-hold.yml (hold-run.ts) all
// read. productionHold() is pure; readHold() fetches its input.
//
// Production is held while
//   1. a `production-red` issue is open, or
//   2. one has closed, and no production check (production-check.yml) has
//      passed yet on main's head at the close or on any commit merged since.
// Closing the issue early so doesn't let green pull requests auto-merge onto
// a still-broken main (#175's rehearsal: closing #210 let #209 merge onto
// #206's break). Once a check passes after the close the hold is gone, so a
// later merge is never held while its own check runs, just as before any
// red issue opened.
//
// A pass counts only if its run started after the newest red issue opened
// (#255): a manual run that opens the issue leaves the head's older push
// pass standing, and closing the issue early must not let that pass lift
// the hold. `run_started_at` is the latest attempt's start, so re-running
// the push run after the issue opened counts.
//
// It lives in .github/policy, which policy.yml and production-hold.yml check
// out alone, and imports nothing outside it. The dispatcher and status
// workflows check out .github/policy beside .github/agents to read it.

import { PRODUCTION_RED } from './policy.ts';

/** The same file as CHECK_WORKFLOW in .github/agents/production-rules.ts. */
export const CHECK_WORKFLOW = 'production-check.yml';
/** Marks the comment on a red issue closed too early, one per waiting commit. */
export const HOLD_MARKER = (sha: string) => `<!-- production-hold: ${sha} -->`;

export interface RedIssue {
  number: number;
  state: 'open' | 'closed';
  /** When it opened (#255). GitHub always sends it; without it no pass is too old. */
  created_at?: string;
  closed_at: string | null;
  pull_request?: unknown;
}

export interface CheckRun {
  id: number;
  head_sha: string;
  /** null while it runs. */
  conclusion: string | null;
  /** Only `push` runs count: a manual run may check another deploy. A re-run keeps `push`. */
  event: string;
  created_at: string;
  /** When the latest attempt started, so a re-run is fresh (#255). GitHub always sends it; without it, created_at. */
  run_started_at?: string;
}

/** Why production is held: an open issue, or a closed one waiting for a passing check on `sha` (main's head). */
export type Hold = { issue: number; open: true } | { issue: number; open: false; sha: string };

export interface HoldInput {
  /** Every `production-red` issue, open or closed. */
  issues: RedIssue[];
  /** Production check runs on main, newest first or in any order. */
  runs: CheckRun[];
  /** main's current head commit. */
  head: string;
}

/** When a run's latest attempt started. */
const started = (r: CheckRun) => r.run_started_at ?? r.created_at;

/** Whether the newest finished run on `sha` passed, in a run started after `since` (the newest red issue opened, #255). */
function passed(runs: CheckRun[], sha: string, since: string): boolean {
  const done = runs.filter((r) => r.head_sha === sha && r.conclusion !== null).sort((a, b) => b.created_at.localeCompare(a.created_at));
  return done[0]?.conclusion === 'success' && started(done[0]) > since;
}

/** The hold, or null when production is green and nothing waits. */
export function productionHold({ issues, runs, head }: HoldInput): Hold | null {
  const red = issues.filter((i) => !i.pull_request);
  const open = red.filter((i) => i.state === 'open').map((i) => i.number);
  if (open.length) return { issue: Math.min(...open), open: true };

  const closed = red.filter((i) => i.state === 'closed' && i.closed_at).sort((a, b) => b.closed_at!.localeCompare(a.closed_at!));
  const last = closed[0];
  if (!last) return null; // no red issue ever: nothing changes

  // main's heads since the close: the newest merge before it (each merge to
  // main starts one push run), every merge after it, and main's head now.
  const pushes = runs.filter((r) => r.event === 'push');
  const before = pushes.filter((r) => r.created_at < last.closed_at!).sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  const heads = new Set([head, ...(before ? [before.head_sha] : []), ...pushes.filter((r) => r.created_at >= last.closed_at!).map((r) => r.head_sha)]);
  // A pass from a run that started before the newest red issue opened proves
  // nothing about the break that issue reports (#255).
  const since = red.map((i) => i.created_at ?? '').reduce((a, b) => (b > a ? b : a), '');
  if ([...heads].some((sha) => passed(pushes, sha, since))) return null;
  return { issue: last.number, open: false, sha: head };
}

/** A GET on this repository: `path` starts after `/repos/<owner>/<repo>`. */
export type Get = <T>(path: string) => Promise<T>;

/** Reads the hold's input from GitHub and decides it. With no closed red issue it reads only the issues. */
export async function readHold(get: Get): Promise<Hold | null> {
  return productionHold(await readHoldInput(get));
}

export async function readHoldInput(get: Get): Promise<HoldInput> {
  const issues = (await get<RedIssue[]>(`/issues?state=all&labels=${PRODUCTION_RED}&per_page=100`)).filter((i) => !i.pull_request);
  if (!issues.length || issues.some((i) => i.state === 'open')) return { issues, runs: [], head: '' };
  const head = (await get<{ sha: string }>('/commits/main')).sha;
  const runs = (await get<{ workflow_runs: CheckRun[] }>(`/actions/workflows/${CHECK_WORKFLOW}/runs?branch=main&event=push&per_page=100`)).workflow_runs;
  return { issues, runs, head };
}

/** The comment on a red issue closed before production's check passed on main's head (#218). */
export function closedEarlyComment(hold: Extract<Hold, { open: false }>): string {
  return [
    HOLD_MARKER(hold.sha),
    `This issue is closed, but the hold stays: it waits for a green production check on \`${hold.sha}\`, main's newest commit.`,
    '',
    "Until then the dispatcher starts no ticket and the `Policy check` holds every pull request but the Project Manager's. It lifts by itself when the check passes on that commit or a later one. To lift it sooner, re-run the production check's run for that commit (ADR-0010 decision 7).",
  ].join('\n');
}

/**
 * What production-hold.yml does after a successful production check: lift
 * (re-run every Policy check and wake the dispatcher) only when that run is
 * what ended a hold, so an ordinary merge's green check changes nothing.
 */
export function liftedBy(input: HoldInput, runId: number): boolean {
  const without = { ...input, runs: input.runs.filter((r) => r.id !== runId) };
  return productionHold(without) !== null && productionHold(input) === null;
}
