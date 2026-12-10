// #791: CI's "Wait for the Cloudflare Preview" step waits at most 30 minutes
// (10 until #1063: Cloudflare queued Previews for 22 minutes on average).
// When the Preview still isn't up, the step after it, PREVIEW_TIMEOUT_STEP,
// fails: that is the marked reason. review.yml's gate (from main, no secret)
// reads the red first CI attempt's jobs, and on that reason hands over to the
// `preview-retry` job (main only, `agents` environment), which asks Cloudflare
// to retry the commit's Preview deployment with CLOUDFLARE_API_TOKEN and then
// re-runs CI's failed jobs once. The token never reaches pull request code.
// A later timeout (attempt 2 on) with nothing else red is `preview-down`
// (#1063): no `Agent review`, never a fix round, and one #web-pm message per
// outage (preview-down.ts); preview-late.yml re-runs CI once Cloudflare's own
// `Cloudflare Pages` finishes.
// The review sweep reaches the same job (#819): for a red first attempt with
// the marked reason it starts review.yml with `sweep: true`, and that run's
// gate reads the head's latest CI run and says `retry-preview` (review-gate.ts).

/** CI's job holding the wait, and the step that fails only when the wait ran out. Pinned by a test against ci.yml. */
export const PREVIEW_JOB = 'URL parity on Preview';
export const PREVIEW_TIMEOUT_STEP = 'Preview not up after 30 minutes';
export const PREVIEW_WAIT_MINUTES = 30;

/** The gate's `go` when it hands a timed-out Preview to the `preview-retry` job. */
export const RETRY_PREVIEW = 'retry-preview';

export interface Job {
  name: string;
  conclusion?: string | null;
  steps?: { name: string; conclusion: string | null }[];
}

/** The marked step by any wait length, so a run from before #1063 ("after 10 minutes") still counts. */
const isTimeoutStep = (name: string) => name === PREVIEW_TIMEOUT_STEP || /^Preview not up after \d+ minutes$/.test(name);

/** Whether a CI run's latest jobs show the Preview wait ran out (the marked reason), not any other red. */
export function previewTimedOut(jobs: Job[] | undefined): boolean {
  return (jobs ?? []).some((j) => j.name === PREVIEW_JOB && (j.steps ?? []).some((s) => isTimeoutStep(s.name) && s.conclusion === 'failure'));
}

const RED_JOB = ['failure', 'cancelled', 'timed_out', 'action_required', 'startup_failure', 'stale'];

/**
 * #1063 decision 5: the Preview wait ran out and no other job is red, so the
 * run is red only because Cloudflare was slow or down. Never a fix round.
 */
export function onlyPreviewTimedOut(jobs: Job[] | undefined): boolean {
  if (!previewTimedOut(jobs)) return false;
  return (jobs ?? []).every((j) => j.name === PREVIEW_JOB || !RED_JOB.includes(j.conclusion ?? ''));
}

/** The gate's `go` for a later attempt that only timed out (#1063): no review, never a fix round. */
export const PREVIEW_DOWN = 'preview-down';

// ---------------------------------------------------------------------------
// The wait (#1063 decision 3): Cloudflare's own `Cloudflare Pages` finishing,
// for up to PREVIEW_WAIT_MINUTES.
//
// Cloudflare's build watch paths are read per push, not per pull request: a
// push changing only NO_PREVIEW_PATHS is skipped, and Cloudflare posts nothing
// for it (its docs: "the check run or commit status will not appear"). So a
// website pull request whose last push only touched, say, docs/ has no check
// on its head. Its website is the same as at the nearest commit below it that
// changed the website, so the wait accepts a check on any commit from the head
// down to that one (previewCandidates), and never further.

export const CLOUDFLARE_PAGES = 'Cloudflare Pages';
/** chesamel-bot's own `Cloudflare Pages` (an engine-only pull request's, #1063) is never Cloudflare's. */
export const BOT_SLUG = 'chesamel-bot';
/** At most this many commits are watched, so each poll costs at most this many calls. */
export const MAX_CANDIDATES = 5;
/** GET /commits/{sha} lists at most 300 files; that many may be more, so it counts as a website change. */
export const COMMIT_FILES_CAP = 300;

export interface CommitInfo {
  sha: string;
  parents: string[];
  files: { filename: string; previous_filename?: string }[];
}

/**
 * The commits whose Preview is the head's: the head, then down its first
 * parents while each commit changed only NO_PREVIEW_PATHS, ending with the
 * first that changed the website (or MAX_CANDIDATES). A commit that can't be
 * read ends the list, so any doubt watches the head alone.
 */
export async function previewCandidates(head: string, read: (sha: string) => Promise<CommitInfo | null>, needs: (paths: string[]) => boolean): Promise<string[]> {
  const out: string[] = [];
  let sha = head;
  while (out.length < MAX_CANDIDATES) {
    out.push(sha);
    const c = await read(sha).catch(() => null);
    if (!c || c.sha !== sha || c.files.length >= COMMIT_FILES_CAP || !c.parents.length) break;
    if (needs(c.files.flatMap((f) => (f.previous_filename ? [f.filename, f.previous_filename] : [f.filename])))) break;
    sha = c.parents[0];
  }
  return out;
}

export interface CfRun {
  status: string;
  conclusion: string | null;
  output?: { summary?: string | null } | null;
  app?: { slug?: string | null } | null;
}

export type PreviewState = { do: 'up'; url: string; sha: string } | { do: 'red'; why: string } | { do: 'wait'; why: string };

const PREVIEW_URL = /https:\/\/[0-9a-f]{8}\.chesamel\.pages\.dev/;

/**
 * Where the wait stands, from Cloudflare's own check on each candidate
 * (nearest the head first; chesamel-bot's are ignored): a green one with a
 * Preview URL is up; else one still going waits; else the nearest finished one
 * that isn't green is red; with none at all it waits.
 */
export function previewState(found: { sha: string; runs: CfRun[] }[]): PreviewState {
  const theirs = found.map((f) => ({ sha: f.sha, run: f.runs.find((r) => r.app?.slug !== BOT_SLUG) ?? null }));
  const green = theirs.find((t) => t.run?.status === 'completed' && t.run.conclusion === 'success');
  if (green) {
    const url = (green.run!.output?.summary ?? '').match(PREVIEW_URL)?.[0];
    return url ? { do: 'up', url, sha: green.sha } : { do: 'red', why: `No Preview URL in the Cloudflare Pages check on ${green.sha.slice(0, 7)}` };
  }
  const going = theirs.find((t) => t.run && t.run.status !== 'completed');
  if (going) return { do: 'wait', why: `Cloudflare Pages: ${going.run!.status} on ${going.sha.slice(0, 7)}` };
  const red = theirs.find((t) => t.run);
  if (red) return { do: 'red', why: `Cloudflare Pages deploy concluded ${red.run!.conclusion} on ${red.sha.slice(0, 7)}` };
  return { do: 'wait', why: 'Cloudflare Pages: not started' };
}

/** GET /commits/{sha}'s shape as a CommitInfo: its parents are objects there, and `files` may be missing. One mapping for every reader. */
export function toCommitInfo(r: { sha: string; parents?: { sha: string }[]; files?: CommitInfo['files'] }): CommitInfo {
  return { sha: r.sha, parents: (r.parents ?? []).map((p) => p.sha), files: r.files ?? [] };
}

/**
 * #1255: the Preview a head with no `Cloudflare Pages` of Cloudflare's own
 * counts, by the same rule CI's wait uses (previewCandidates, then
 * previewState): Cloudflare's green check on a commit below it with the same
 * website. Null when the head has a check of Cloudflare's own (that one
 * decides, as before), when no commit below has the same website, or when
 * the nearest state isn't a green Preview below the head (still going, red,
 * or nothing): the gate then waits, as before.
 */
export async function previewBelow(o: {
  head: string;
  read: (sha: string) => Promise<CommitInfo | null>;
  needs: (paths: string[]) => boolean;
  checks: (sha: string) => Promise<CfRun[]>;
}): Promise<{ sha: string; url: string } | null> {
  const headRuns = await o.checks(o.head);
  if (headRuns.some((r) => r.app?.slug !== BOT_SLUG)) return null;
  const candidates = await previewCandidates(o.head, o.read, o.needs);
  if (candidates.length < 2) return null;
  const found = [{ sha: o.head, runs: headRuns }];
  for (const sha of candidates.slice(1)) found.push({ sha, runs: await o.checks(sha) });
  const state = previewState(found);
  return state.do === 'up' && state.sha !== o.head ? { sha: state.sha, url: state.url } : null;
}

export type WaitResult = { up: string } | { red: string } | { timedOut: string };

/** Polls until the Preview is up, red, or `minutes` pass; reads each candidate's checks once per poll. */
export async function waitForPreview(o: {
  candidates: string[];
  checks: (sha: string) => Promise<CfRun[]>;
  sleep: (ms: number) => Promise<unknown>;
  now: () => number;
  minutes?: number;
  pollSeconds?: number;
  log?: (line: string) => void;
}): Promise<WaitResult> {
  const deadline = o.now() + (o.minutes ?? PREVIEW_WAIT_MINUTES) * 60_000;
  for (;;) {
    const found = [];
    for (const sha of o.candidates) found.push({ sha, runs: await o.checks(sha) });
    const state = previewState(found);
    if (state.do === 'up') return { up: state.url };
    if (state.do === 'red') return { red: state.why };
    if (o.now() >= deadline) return { timedOut: `${state.why}, still, after ${o.minutes ?? PREVIEW_WAIT_MINUTES} minutes` };
    o.log?.(state.why);
    await o.sleep((o.pollSeconds ?? 60) * 1000);
  }
}

// ---------------------------------------------------------------------------
// The second chance (#1063 decision 4): Cloudflare's own `Cloudflare Pages`
// finished after CI's wait ran out, so preview-late.yml re-runs CI's failed
// jobs with its own job token (chesamel-bot gets no Actions permission).

/** Whether CI's run for a pull request's head should re-run now that Cloudflare finished: it ended red on the Preview wait. */
export function lateRerun(ci: { status: string; conclusion: string | null } | null | undefined, jobs: Job[] | undefined): boolean {
  return !!ci && ci.status === 'completed' && ci.conclusion !== 'success' && previewTimedOut(jobs);
}

// ---------------------------------------------------------------------------
// Hands-free through an outage (#1063 decision 6): the second timeout (about
// an hour after the first wait began) posts one #web-pm message per outage.
// The outage ends when Cloudflare's own `Cloudflare Pages` goes green on any
// open pull request's head or main's, after the last such message.

/** Slack metadata event type that marks the outage message in #web-pm. */
export const PREVIEW_DOWN_EVENT = 'chesamel_previews_down';

export function previewDownText(pr: number): string {
  return [
    "Cloudflare's Previews aren't coming up (an outage, or the build limit), so pull requests that change the website are paused.",
    `They carry on by themselves once Cloudflare builds again: nothing for you to do. First seen on pull request #${pr}.`,
  ].join(' ');
}

/**
 * Whether to post the outage message: never posted, or posted before
 * Cloudflare last went green (that outage ended). `postedAt` and
 * `lastGreenAt` are milliseconds, or null when unknown.
 */
export function shouldPostOutage(postedAt: number | null, lastGreenAt: number | null): boolean {
  if (postedAt === null) return true;
  return lastGreenAt !== null && lastGreenAt > postedAt;
}

export interface PreviewDeployment {
  id: string;
  short_id?: string;
  environment: string;
  created_on: string;
  deployment_trigger?: { metadata?: { commit_hash?: string } };
  latest_stage?: { name: string; status: string };
}

export type RetryPlan = { do: 'retry'; id: string; stage: string } | { do: 'skip'; why: string };

/**
 * What to ask Cloudflare for commit `sha`, given its Pages deployments: retry
 * the newest Preview deployment of that commit, unless it already deployed (the
 * CI re-run then finds it green) or there is none (nothing to retry: Cloudflare
 * never started it). Either way the CI re-run still happens.
 */
export function deployRetryPlan(deployments: PreviewDeployment[], sha: string): RetryPlan {
  const newest = deployments
    .filter((d) => d.environment === 'preview' && d.deployment_trigger?.metadata?.commit_hash === sha)
    .sort((a, b) => b.created_on.localeCompare(a.created_on))[0];
  if (!newest) return { do: 'skip', why: `no Cloudflare Preview deployment of ${sha.slice(0, 7)} was found, so there was nothing to retry` };
  const stage = newest.latest_stage ? `${newest.latest_stage.name} ${newest.latest_stage.status}` : 'unknown';
  if (newest.latest_stage?.name === 'deploy' && newest.latest_stage.status === 'success')
    return { do: 'skip', why: `Cloudflare's Preview deployment ${newest.short_id ?? newest.id} of ${sha.slice(0, 7)} has deployed since, so it wasn't retried` };
  return { do: 'retry', id: newest.id, stage };
}
