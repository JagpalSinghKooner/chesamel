// The canary hold (#1290, ADR-0020 decisions 1, 2 and 4): after a merge that
// changes how agents run, the Developer's and the Reviewer's canaries (#1289)
// run before any real ticket starts, and a failure holds the queue.
//
// - Which merges: a change under security-events.ts's WATCHED folders (#1170)
//   or `scripts/` (CANARY_PREFIXES, built from that one list, never a copy).
// - after-merge: dispatcher.yml's after-merge job runs canary-start.ts, which
//   sends kind `canary` for the merge commit (canaryPayload()), as chesamel-bot.
// - The hold: dispatch.ts's fill reads main's newest such merge and the
//   `Canary (developer)` and `Canary (reviewer)` checks on it and the commits
//   after it (a canary records on main's head when it starts, #1289), and
//   starts no frontier ticket until both passed (canaryState(), canaryHold()).
//   An open `breaker` issue holds it too. Fix rounds, rebases, Coordinator runs
//   and merges carry on, as under a pause: only the fill reads this.
// - #1291: a merge touching another model workflow's own files (OWN_FILES in
//   canary-request.ts) starts that workflow's canary too, and the hold waits
//   for every canary the merge started (canaryRolesFor() on its files).
// - 30 minutes after the merge, a canary with no result counts as failed.
// - dispatcher.yml's canary-watch job (canary-watch.ts) follows the canaries:
//   a pass wakes the fill (kind `freed`), a failure opens one `breaker` issue
//   and posts one #web-pm message (watchStep()), never two for one merge
//   (breakerMark()). A later system merge's watch cancels an earlier one's.
//
// Pure rules, except readCanaryState(), which reads GitHub through the `get`
// it is given. tests/site-agents-canary-hold.spec.ts runs them.

import { BOT, BREAKER, NEEDS_HUMAN, PROJECT_MANAGER, type Payload } from './engine.ts';
import { WATCHED, pullOfSubject } from './security-events.ts';
import { ALWAYS_CANARIES, canaryRolesFor, canaryStarts, type CanaryRole } from './canary-request.ts';

/** The folders whose change on main starts the canaries and holds the fill: #1170's list, plus `scripts/` (#1221's keep-log.mjs lived there). */
export const CANARY_PREFIXES: readonly string[] = [...WATCHED.map((w) => w.prefix), 'scripts/'];

/** A canary with no result this long after its merge counts as failed. */
export const CANARY_WAIT_MINUTES = 30;

/** The App that posts `Canary (<role>)` (canary-record.ts); anyone else's check of that name never counts. */
export const CANARY_APP = 'chesamel-bot';

/** At most this many commits' checks are read, from the merge up to main's head. */
export const MAX_CHECKED = 10;

/** The canary check's name for a Role (canary-rules.ts canaryCheck(), kept equal by the spec; that file imports far more). */
const checkName = (role: string) => `Canary (${role})`;

/** Whether a merge changing these files (both names of a rename) starts the canaries. */
export const startsCanary = (files: string[]) => files.some((f) => CANARY_PREFIXES.some((p) => f.startsWith(p)));

/**
 * The kind `canary` after-merge sends for the merge commit, as chesamel-bot:
 * the Developer and the Reviewer every time, plus (#1291) each canary whose
 * own files the merge touched (`roles`, from canaryRolesFor()).
 */
export function canaryPayload(o: { sha: string; pull: number; roles?: readonly CanaryRole[] }): Payload {
  return {
    kind: 'canary',
    ticket: null,
    actor: BOT,
    message: `#${o.pull} changed how agents run: its canaries run before any ticket starts (#1290)`,
    canary: { sha: o.sha, workflows: [...(o.roles ?? ALWAYS_CANARIES)] },
  };
}

/** One commit on main: its sha, when it landed (the committer's date: GitHub's, for a merge) and its subject. */
export interface MainCommit {
  sha: string;
  at: string;
  subject: string;
}

/**
 * Main's newest system merge: the latest landed among `system`, the newest
 * commit on main touching each prefix (a squash merge lands with GitHub's
 * date as its committer's). Null when there is none.
 */
export function newestSystemMerge(system: MainCommit[]): MainCommit | null {
  return [...system].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0] ?? null;
}

/**
 * The commits whose checks are read, at most MAX_CHECKED: the merge and the
 * commits just after it (where its canaries record, as they start on main's
 * head), then main's newest (where a canary run again by hand records).
 * `after` is main's commits after the merge, oldest first.
 */
export function commitsToRead(merge: MainCommit, after: MainCommit[]): MainCommit[] {
  const range = [merge, ...after];
  if (range.length <= MAX_CHECKED) return range;
  const half = Math.floor(MAX_CHECKED / 2);
  return [...range.slice(0, half), ...range.slice(-(MAX_CHECKED - half))];
}

/** A check run as GitHub's check-runs API gives it (only these fields). */
export interface CanaryCheckRun {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
  app?: { slug: string } | null;
  details_url?: string | null;
  html_url?: string | null;
}

export interface CanaryFailure {
  role: CanaryRole;
  /** `failed`: its check failed; `timeout`: no result 30 minutes after the merge. */
  why: 'failed' | 'timeout';
  /** The failed canary's run (its check's details_url), or null. */
  url: string | null;
}

export type CanaryState =
  | { state: 'none' }
  | { state: 'passed'; merge: MainCommit }
  | { state: 'pending'; merge: MainCommit; missing: CanaryRole[]; until: string }
  | { state: 'failed'; merge: MainCommit; failed: CanaryFailure[] };

/** When a canary of this merge with no result counts as failed. */
export const deadlineOf = (merge: MainCommit) => new Date(Date.parse(merge.at) + CANARY_WAIT_MINUTES * 60_000).toISOString();

/**
 * Where main's newest system merge stands: for each canary it started
 * (`roles`, the Developer and the Reviewer when not given; #1291 adds each
 * whose own files it touched), the newest finished `Canary (<role>)` check
 * chesamel-bot posted on the merge or a commit after it decides. All green:
 * `passed`. One red: `failed` at once. One missing: `pending` until 30
 * minutes after the merge, then `failed` (`timeout`).
 */
export function canaryState(o: { merge: MainCommit | null; checks: CanaryCheckRun[]; now: Date; roles?: readonly CanaryRole[] }): CanaryState {
  if (!o.merge) return { state: 'none' };
  const merge = o.merge;
  const until = deadlineOf(merge);
  const late = o.now.getTime() >= Date.parse(until);
  const failed: CanaryFailure[] = [];
  const missing: CanaryRole[] = [];
  for (const role of o.roles ?? ALWAYS_CANARIES) {
    const newest = o.checks
      .filter((c) => c.name === checkName(role) && c.app?.slug === CANARY_APP && c.status === 'completed')
      .sort((a, b) => b.id - a.id)[0];
    if (newest?.conclusion === 'success') continue;
    if (newest) failed.push({ role, why: 'failed', url: newest.details_url || newest.html_url || null });
    else missing.push(role);
  }
  if (!failed.length && !missing.length) return { state: 'passed', merge };
  if (failed.length || late) return { state: 'failed', merge, failed: [...failed, ...(late ? missing.map((role) => ({ role, why: 'timeout' as const, url: null })) : [])] };
  return { state: 'pending', merge, missing, until };
}

const short = (sha: string) => sha.slice(0, 7);
const mergeName = (m: MainCommit) => {
  const pull = pullOfSubject(m.subject);
  return pull ? `#${pull} (${short(m.sha)})` : short(m.sha);
};
const roleList = (roles: string[]) => roles.map((r) => `\`${checkName(r)}\``).join(' and ');

/**
 * Why the fill starts nothing, or null: the oldest open `breaker` issue, else
 * main's newest system merge without every canary it started passing. plan()
 * returns it as `held`.
 */
export function canaryHold(state: CanaryState, breakers: number[]): string | null {
  if (breakers.length) return `the breaker #${Math.min(...breakers)} is open, so no ticket starts until it is closed (#1290, ADR-0020)`;
  if (state.state === 'pending')
    return `main's newest change to how agents run, ${mergeName(state.merge)}, waits for ${roleList(state.missing)}, so no ticket starts until they pass (#1290); without a result by ${state.until.slice(11, 16)} UTC they count as failed`;
  if (state.state === 'failed')
    return `main's newest change to how agents run, ${mergeName(state.merge)}, has no passing ${roleList(state.failed.map((f) => f.role))}, so no ticket starts until every canary it started passes on main (#1290, #1291)`;
  return null;
}

/** How to start a failed canary again by hand on main, named in the breaker issue. */
const byHand = (role: CanaryRole) => {
  const [start] = canaryStarts({ sha: '', workflows: [role] });
  return start.inputs.canary ? `\`${start.file}\` with \`canary\` ticked` : `\`${start.file}\` in mode \`canary\``;
};

/** What canary-watch.ts does on one look: wait, wake the fill, open the breaker, or stop. */
export type WatchStep = { do: 'wait' } | { do: 'wake' } | { do: 'breaker' } | { do: 'stop'; why: string };

/** One look: `breakerOpened` says a `breaker` issue for this merge exists already, open or closed (breakerMark()). */
export function watchStep(state: CanaryState, breakerOpened: boolean): WatchStep {
  if (state.state === 'none') return { do: 'stop', why: 'no change to how agents run on main' };
  if (state.state === 'pending') return { do: 'wait' };
  if (state.state === 'passed') return { do: 'wake' };
  return breakerOpened ? { do: 'stop', why: `a breaker issue for ${short(state.merge.sha)} was opened already` } : { do: 'breaker' };
}

/** The hidden first line of a canary's breaker issue: one per merge, open or closed. */
export const breakerMark = (sha: string) => `<!-- canary-breaker: ${sha} -->`;

/** Whether chesamel-bot already opened a breaker issue for this merge. */
export const breakerOpenedFor = (issues: { user: { login: string } | null; body: string | null }[], sha: string) =>
  issues.some((i) => i.user?.login === BOT && (i.body ?? '').split('\n')[0] === breakerMark(sha));

const failureLine = (f: CanaryFailure, md: boolean) => {
  const what = f.why === 'timeout' ? `no result ${CANARY_WAIT_MINUTES} minutes after the merge` : 'failed';
  if (!f.url) return `\`${checkName(f.role)}\`: ${what}`;
  return md ? `\`${checkName(f.role)}\`: ${what} ([run](${f.url}))` : `\`${checkName(f.role)}\`: ${what} (<${f.url}|run>)`;
};

/** The breaker issue a failed canary opens, as chesamel-bot: labelled `breaker` and `needs-human`. */
export function breakerIssue(o: { merge: MainCommit; failed: CanaryFailure[]; repo: string; run: string }): { title: string; body: string; labels: string[] } {
  const pull = pullOfSubject(o.merge.subject);
  const commit = `https://github.com/${o.repo}/commit/${o.merge.sha}`;
  const where = pull ? `#${pull} ([${short(o.merge.sha)}](${commit}))` : `[${short(o.merge.sha)}](${commit})`;
  return {
    title: `Canary failed after ${pull ? `#${pull}` : short(o.merge.sha)}: no new ticket starts`,
    body: [
      breakerMark(o.merge.sha),
      `@${PROJECT_MANAGER}, the canaries after ${where}, which changed how agents run, didn't pass (#1290, ADR-0020):`,
      '',
      ...o.failed.map((f) => `- ${failureLine(f, true)}`),
      '',
      `While this issue is open, no new ticket starts. Fix rounds, rebases, Coordinator runs and merges carry on. No ticket starts either until every canary main's newest change to how agents run started passes on main: the next such merge runs its own, or run each failed one again by hand on main (${o.failed.map((f) => byHand(f.role)).join(', ')}) when the cause was outside, such as a Claude outage.`,
      '',
      `Close this issue, or say "resume" in #web-pm, once it is dealt with. [The watch](${o.run})`,
    ].join('\n'),
    labels: [BREAKER, NEEDS_HUMAN],
  };
}

/** The one #web-pm message for a breaker issue, linking it, the merge's pull request and the failed runs. */
export function breakerText(o: { issue: number; merge: MainCommit; failed: CanaryFailure[]; repo: string }): string {
  const pull = pullOfSubject(o.merge.subject);
  const commit = `<https://github.com/${o.repo}/commit/${o.merge.sha}|${short(o.merge.sha)}>`;
  const where = pull ? `<https://github.com/${o.repo}/pull/${pull}|#${pull}> (${commit})` : commit;
  return [
    `Canary failed: after ${where} changed how agents run, no new ticket starts.`,
    ...o.failed.map((f) => `• ${failureLine(f, false)}`),
    `<https://github.com/${o.repo}/issues/${o.issue}|#${o.issue}> holds the queue until it is closed or you say "resume", and the canaries pass on main.`,
  ].join('\n');
}

/** The poke once every canary the merge started passed: the fill runs again. chesamel-bot sends it (canary-watch.ts). */
export function passedPayload(merge: MainCommit): Payload {
  return { kind: 'freed', ticket: null, actor: BOT, message: `canaries passed for ${mergeName(merge)}, so the fill runs again (#1290)` };
}

type Get = <T>(path: string) => Promise<T>;
type ApiCommit = { sha: string; commit: { message: string; committer: { date: string } | null } };
const toMain = (c: ApiCommit): MainCommit => ({ sha: c.sha, at: c.commit.committer?.date ?? '', subject: c.commit.message.split('\n')[0] });

/** The files a commit changed, both names of a rename, from GitHub's single-commit API (at most its first 300). */
export const commitFiles = (c: { files?: { filename: string; previous_filename?: string }[] } | null | undefined): string[] =>
  (c?.files ?? []).flatMap((f) => (f.previous_filename ? [f.filename, f.previous_filename] : [f.filename]));

/**
 * One commit's `Canary (<role>)` check runs, asked by name (#1358): main's
 * head collects hundreds of skipped check runs within minutes, listed newest
 * first, so an unfiltered page of 100 soon loses the canaries.
 */
export const canaryChecksPath = (sha: string, role: string) => `/commits/${sha}/check-runs?check_name=${encodeURIComponent(checkName(role))}&filter=all&per_page=100`;

/**
 * Reads main's newest system merge, the canaries it started and their checks,
 * then canaryState(). Calls: one per prefix (the newest commit on main
 * touching it), one for the merge's files (#1291: which canaries it started),
 * one compare (main's commits after the merge, up to 250, oldest first) and,
 * for each commit read (commitsToRead()), one per canary the merge started,
 * asked by name (#1358).
 */
export async function readCanaryState(get: Get, now: Date): Promise<CanaryState> {
  const system: MainCommit[] = [];
  for (const prefix of CANARY_PREFIXES) {
    const [newest] = await get<ApiCommit[]>(`/commits?sha=main&path=${encodeURIComponent(prefix.replace(/\/$/, ''))}&per_page=1`);
    if (newest) system.push(toMain(newest));
  }
  const merge = newestSystemMerge(system);
  if (!merge) return canaryState({ merge: null, checks: [], now });
  const roles = canaryRolesFor(commitFiles(await get<{ files?: { filename: string; previous_filename?: string }[] }>(`/commits/${merge.sha}`)));
  const after = (await get<{ commits: ApiCommit[] }>(`/compare/${merge.sha}...main`)).commits.map(toMain);
  const checks: CanaryCheckRun[] = [];
  for (const c of commitsToRead(merge, after)) {
    for (const role of roles) {
      const res = await get<{ check_runs: CanaryCheckRun[] }>(canaryChecksPath(c.sha, role));
      checks.push(...res.check_runs.filter((r) => r.name === checkName(role)));
    }
  }
  return canaryState({ merge, checks, now, roles });
}
