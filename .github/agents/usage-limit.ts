// A run that ends on the Claude usage limit waits for the reset and runs
// again, instead of escalating (#322). Pure functions with no network, so
// tests/site-agents-usage-limit.spec.ts can run them; the network half is
// usage-limit-github.ts (the close-out jobs) and usage-limit-retry.ts (the
// wait workflow, .github/workflows/usage-limit-wait.yml).
//
// Settled on #322:
// 1. A run whose final message says `You've hit your … limit · resets <time>`
//    adds no `needs-human`: a job waits until MARGIN_MINUTES after the reset,
//    then starts the same run again. A reset further away than a GitHub job
//    can wait, or one that can't be read, escalates as before. Each wait posts
//    one comment naming the reset time and "wait n of 3".
// 2. At most MAX_WAITS waits: the 4th limit hit of the same run escalates.
// 3. A waiting Role ticket keeps its `in-progress` slot.
// 4. The retry is skipped if anything moved during the wait (retryDecision).
// 5. Every Role and `Agent review`; Consolidation is unchanged.
//
// #435 decisions 3 and 4: a builder Role run that failed on GitHub's API
// limit waits the same way, through the same wait workflow, with the
// payload's `reason` set to `github-api` (absent reads as `claude`). It counts
// as the API limit only when both agree: chesamel-bot's free `rate_limit`
// reading shows 0 left with the reset still ahead, and the work job's log says
// `API rate limit exceeded` (apiLimitPlan). The MAX_WAITS cap is shared
// between both reasons: `waits` counts every wait of the run. #569: review,
// Coordinator and Designer runs take the same path (usage-limit-github.ts).

//
// #1289: a canary (mode `canary`, ADR-0020) waits the same way. It has no
// ticket or pull request, so its payload's `subject` is 0 and its `head` the
// commit it ran on; the retry starts the canary again unless a newer canary of
// the same workflow started meanwhile, and posts no comment anywhere.

import { NEEDS_HUMAN, NEEDS_INFO } from './engine.ts';
import { CANARY_MODE } from './canary-request.ts';

export const MAX_WAITS = 3;
export const MARGIN_MINUTES = 5;
/** A GitHub-hosted job runs at most 360 minutes; the wait job needs a few for itself. */
export const MAX_WAIT_MINUTES = 345;
export const WAIT_MARK = '<!-- usage-limit-wait -->';

/** The job a builder's Report job closes out, by name, in this workflow run (#435). */
export const WORK_JOB = 'Work the ticket';

/**
 * #569: the model job each other close-out reads, by name: review.yml's
 * `verdict` closes out `Review`, role-coordinator.yml's `apply` `Coordinate`,
 * role-designer.yml's `apply` `Design`. Kept here, not in
 * usage-limit-github.ts, so a test can import them without loading github.ts,
 * which throws with no GITHUB_TOKEN.
 */
export const MODEL_JOBS = { review: 'Review', coordinator: 'Coordinate', designer: 'Design' } as const;

/** The workflows that wait (decision 5), with the modes each may be started in. */
export const WAITING_WORKFLOWS: Record<string, readonly string[]> = {
  // #1289: every builder workflow carries the canary mode, since the copies stay copies of role-developer.yml.
  'role-developer.yml': ['build', 'fix', 'rebase', CANARY_MODE],
  'role-content-writer.yml': ['build', 'fix', 'rebase', CANARY_MODE],
  'role-seo-specialist.yml': ['build', 'fix', 'rebase', CANARY_MODE],
  'role-harness-developer.yml': ['build', 'fix', 'rebase', CANARY_MODE],
  // #1291: the Designer's and the Coordinator's canaries wait too. Consolidation's can't (no job may start the wait).
  'role-designer.yml': ['build', CANARY_MODE],
  // #633: a refresh holds its stale ticket's slot while it waits.
  // #950: a pull request's check (`pr-check`, named by the pull request) waits as the others do.
  'role-coordinator.yml': ['split', 'check', 'refresh', 'intake', 'pr-check', CANARY_MODE],
  'review.yml': ['review', CANARY_MODE],
};

/** A canary's wait (#1289): no subject, its commit as `head`. */
export const isCanaryWait = (p: Pick<WaitPayload, 'mode'>) => p.mode === CANARY_MODE;

/** A canary run's title (`Developer: canary #`, `Agent review: canary`, `Coordinator: canary`, `Designer: canary`): a newer one skips a canary's retry. */
export const namesCanary = (title: string) => /: canary\b/.test(title);

const LIMIT = /(?:You've\s+)?hit your ([^\n·]*?)\s*limit\s*·\s*resets\s+([^\n]+)/i;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** The limit line in a run's final message, or null when the run didn't end on the limit. */
export function limitHit(finalMessage: string | null | undefined): { line: string; resets: string } | null {
  const m = (finalMessage ?? '').match(LIMIT);
  return m ? { line: m[0].trim(), resets: m[2].trim() } : null;
}

/**
 * When the limit resets, from the text after `resets`: `10:40pm (UTC)`,
 * `11pm (UTC)`, `Dec 9, 3pm (UTC)` or `Dec 9 at 3:30pm (UTC)`. The runner's
 * clock is UTC, so no zone reads as UTC; any other zone is not read. A time
 * alone is its next occurrence after `now`.
 */
export function resetTime(resets: string, now: Date): Date | null {
  const m = resets.trim().match(/^(?:([a-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(?:at\s+)?)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\s*(?:\(([^)]*)\))?\.?$/i);
  if (!m) return null;
  const [, mon, day, h, min = '0', ampm, zone] = m;
  if (zone && !/^(utc|gmt|etc\/utc)$/i.test(zone.trim())) return null;
  let hour = Number(h);
  if (hour < 1 || hour > 12 || Number(min) > 59) return null;
  hour = (hour % 12) + (ampm.toLowerCase() === 'pm' ? 12 : 0);
  if (mon) {
    const month = MONTHS.indexOf(mon.toLowerCase());
    if (month < 0) return null;
    let at = new Date(Date.UTC(now.getUTCFullYear(), month, Number(day), hour, Number(min)));
    // A date more than a month back is next year's (a reset is never long past).
    if (at.getTime() < now.getTime() - 31 * 86_400_000) at = new Date(Date.UTC(now.getUTCFullYear() + 1, month, Number(day), hour, Number(min)));
    return at;
  }
  const at = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), hour, Number(min)));
  return at.getTime() <= now.getTime() ? new Date(at.getTime() + 86_400_000) : at;
}

/** Why a run waits (#435 decision 4). */
export type WaitReason = 'claude' | 'github-api';
export const WAIT_REASONS: readonly WaitReason[] = ['claude', 'github-api'];

export type LimitPlan =
  | { do: 'none' }
  | { do: 'wait'; until: Date; wait: number; line: string; resets: string; reason: WaitReason }
  | { do: 'escalate'; why: string };

/** What a close-out job does with a run's final message, given how many waits this run already had. */
export function limitPlan(finalMessage: string | null | undefined, now: Date, waitsSoFar: number): LimitPlan {
  const hit = limitHit(finalMessage);
  if (!hit) return { do: 'none' };
  if (waitsSoFar >= MAX_WAITS) return { do: 'escalate', why: `it hit the usage limit again after ${MAX_WAITS} waits (#322): ${hit.line}` };
  const reset = resetTime(hit.resets, now);
  if (!reset) return { do: 'escalate', why: `it hit the usage limit and the reset time couldn't be read (#322): ${hit.line}` };
  const until = new Date(reset.getTime() + MARGIN_MINUTES * 60_000);
  if (until.getTime() - now.getTime() > MAX_WAIT_MINUTES * 60_000)
    return { do: 'escalate', why: `it hit the usage limit and the reset is more than ${MAX_WAIT_MINUTES} minutes away, longer than a job can wait (#322): ${hit.line}` };
  return { do: 'wait', until, wait: waitsSoFar + 1, line: hit.line, resets: hit.resets, reason: 'claude' };
}

/** The phrase GitHub's API answers a refused call with, as the work job's log shows it. */
export const API_LIMIT_LOG = 'API rate limit exceeded';

/** One resource of GitHub's `GET /rate_limit` reading. */
export interface RateResource {
  remaining: number;
  /** Seconds since the epoch. */
  reset: number;
}

/**
 * #435 decision 3: what a Report job does with a failed work job. The API
 * limit only when both agree: a resource of the `rate_limit` reading has 0
 * left with its reset still ahead, and the log names the limit. Otherwise
 * none, and the failure stays a real failure.
 */
export function apiLimitPlan(o: { resources: RateResource[]; logHit: boolean; now: Date; waitsSoFar: number }): LimitPlan {
  const spent = o.resources.filter((r) => r.remaining === 0 && r.reset * 1000 > o.now.getTime()).sort((a, b) => b.reset - a.reset)[0];
  if (!spent || !o.logHit) return { do: 'none' };
  const reset = new Date(spent.reset * 1000);
  const resets = reset.toISOString().replace(/:\d{2}\.\d{3}Z$/, ' UTC').replace('T', ' ');
  const line = `${API_LIMIT_LOG} (0 left, resets ${resets})`;
  if (o.waitsSoFar >= MAX_WAITS) return { do: 'escalate', why: `it hit GitHub's API limit again after ${MAX_WAITS} waits (#435): ${line}` };
  const until = new Date(reset.getTime() + MARGIN_MINUTES * 60_000);
  if (until.getTime() - o.now.getTime() > MAX_WAIT_MINUTES * 60_000)
    return { do: 'escalate', why: `it hit GitHub's API limit and the reset is more than ${MAX_WAIT_MINUTES} minutes away (#435): ${line}` };
  return { do: 'wait', until, wait: o.waitsSoFar + 1, line, resets, reason: 'github-api' };
}

/** Whether a log names GitHub's API limit. */
export const logNamesApiLimit = (log: string | null | undefined) => (log ?? '').includes(API_LIMIT_LOG);

/**
 * #739: the notice rate-limit.ts's fetchWithLimit logs as it starts waiting
 * for the reset: `… refused for GitHub's API limit (403); waiting 1805 seconds
 * for the reset, then trying once more (#435)`. Not its warning when it won't
 * wait (`refused for GitHub's API limit, and the reset is unknown …`).
 */
export const API_WAIT_LOG = /refused for GitHub's API limit \(\d{3}\); waiting \d+ seconds for the reset/;

/** Whether a log shows github.ts waiting for GitHub's API reset (#739). */
export const logShowsApiWait = (log: string | null | undefined) => API_WAIT_LOG.test(log ?? '');

/**
 * #739 (the Project Manager, 7 Dec 2026: "retry automatically"): a model job
 * (`Review`, `Coordinate`, `Design`) stopped by its time cap while github.ts
 * was waiting for GitHub's API reset counts as the API limit, and waits
 * through usage-limit-wait.yml with `reason: github-api`, sharing the 3-wait
 * cap. The log test for such a job: the wait's notice, since a wait cut off
 * never logs `API rate limit exceeded`. Any other failure keeps that test.
 * The reading must still show 0 left with the reset ahead (apiLimitPlan), so a
 * wait that ended before the cap doesn't count.
 */
export const apiLimitLogTest = (timeCap: boolean) => (timeCap ? logShowsApiWait : logNamesApiLimit);

/** What the wait workflow needs to start the same run again. */
export interface WaitPayload {
  workflow: string;
  /** The ticket for a Role run; the pull request for a review. */
  subject: number;
  mode: string;
  /** A review's head commit: the retry is skipped once it moves. */
  head?: string;
  waits: number;
  until: string;
  /** The run that hit the limit: a newer run of the same subject skips the retry. */
  run_id: number;
  /** #435: which limit; absent is `claude` (payloads from before #435). */
  reason?: WaitReason;
}

/** Why a payload can't be used, or null. The wait workflow trusts nothing it didn't check. */
export function waitPayloadProblem(p: Partial<WaitPayload> | null | undefined): string | null {
  if (!p || typeof p !== 'object') return 'no payload';
  const modes = typeof p.workflow === 'string' ? WAITING_WORKFLOWS[p.workflow] : undefined;
  if (!modes) return `workflow ${JSON.stringify(p.workflow)} doesn't wait for the usage limit`;
  if (typeof p.mode !== 'string' || !modes.includes(p.mode)) return `mode ${JSON.stringify(p.mode)} isn't one of ${modes.join(', ')}`;
  if (p.mode === CANARY_MODE) {
    if (p.subject !== 0) return 'a canary has no subject: 0';
    if (!/^[0-9a-f]{40}$/.test(p.head ?? '')) return 'a canary needs the 40-character commit it ran on';
  } else if (!Number.isInteger(p.subject) || p.subject! < 1) return 'subject must be a positive whole number';
  if (p.workflow === 'review.yml' && !/^[0-9a-f]{40}$/.test(p.head ?? '')) return 'a review needs its 40-character head commit';
  if (!Number.isInteger(p.waits) || p.waits! < 1 || p.waits! > MAX_WAITS) return `waits must be 1 to ${MAX_WAITS}`;
  if (typeof p.until !== 'string' || Number.isNaN(Date.parse(p.until))) return 'until must be a date';
  if (!Number.isInteger(p.run_id) || p.run_id! < 1) return 'run_id must be a positive whole number';
  if (p.reason !== undefined && !WAIT_REASONS.includes(p.reason)) return `reason ${JSON.stringify(p.reason)} isn't one of ${WAIT_REASONS.join(', ')}`;
  return null;
}

/** Seconds to sleep until `until`, never below 0 nor above the job's limit. */
export function sleepSeconds(until: string, now: Date): number {
  return Math.max(0, Math.min(MAX_WAIT_MINUTES * 60, Math.ceil((Date.parse(until) - now.getTime()) / 1000)));
}

/** A run's title names its subject as `#<n>` (run-name in every Role workflow and review.yml). */
export const namesSubject = (title: string, n: number) => new RegExp(`#${n}(?!\\d)`).test(title);

export interface RetryState {
  open: boolean;
  labels: string[];
  /** Runs of the same workflow started after the one that hit the limit. */
  newerRuns: { id: number; title: string }[];
  /** A review only: the pull request's head now, and whether chesamel-bot's `Agent review` is on it. */
  head?: string;
  reviewed?: boolean;
}

/** Decision 4: start the same run again only if nothing moved during the wait. */
export function retryDecision(p: WaitPayload, s: RetryState): { retry: true } | { retry: false; why: string } {
  // #1289: a canary has no ticket or pull request; only a newer canary of the same workflow is a move.
  if (isCanaryWait(p)) {
    const newer = s.newerRuns.find((r) => r.id > p.run_id && namesCanary(r.title));
    return newer ? { retry: false, why: `a newer canary of ${p.workflow} started (${newer.id})` } : { retry: true };
  }
  const what = p.workflow === 'review.yml' ? `pull request #${p.subject}` : `#${p.subject}`;
  // A Coordinator `check` always runs on a closed request (request-done), so closed is no move there.
  const closedIsNormal = p.workflow === 'role-coordinator.yml' && p.mode === 'check';
  if (!s.open && !closedIsNormal) return { retry: false, why: `${what} is closed` };
  const stop = s.labels.find((l) => l === NEEDS_HUMAN || l === NEEDS_INFO);
  if (stop) return { retry: false, why: `${what} carries \`${stop}\`` };
  const newer = s.newerRuns.find((r) => r.id > p.run_id && namesSubject(r.title, p.subject));
  if (newer) return { retry: false, why: `a newer run of ${what} started (${newer.id})` };
  if (p.workflow === 'review.yml') {
    if (s.head !== p.head) return { retry: false, why: `${what}'s head moved from ${p.head!.slice(0, 7)} to ${(s.head ?? 'none').slice(0, 7)}` };
    if (s.reviewed) return { retry: false, why: `${what} already has an \`Agent review\` on ${p.head!.slice(0, 7)}` };
  }
  return { retry: true };
}

/** The workflow_dispatch inputs that start the same run again. */
export function retryInputs(p: WaitPayload): Record<string, string> {
  if (isCanaryWait(p)) return p.workflow === 'review.yml' ? { canary: 'true', waits: String(p.waits) } : { mode: CANARY_MODE, waits: String(p.waits) };
  if (p.workflow === 'review.yml') return { pr: String(p.subject), sweep: 'true', waits: String(p.waits) };
  return { ticket: String(p.subject), mode: p.mode, waits: String(p.waits) };
}

/** The limit a reason names in a comment, and the ticket that settled it. */
const LIMIT_NAME: Record<WaitReason, { name: string; ticket: string }> = {
  claude: { name: 'the Claude usage limit', ticket: '#322' },
  'github-api': { name: "GitHub's API limit", ticket: '#435' },
};

/** The one comment a wait posts (decision 1). */
export function waitComment(o: { who: string; until: Date; resets: string; wait: number; run: string; reason?: WaitReason }): string {
  const at = o.until.toISOString().replace(/:\d{2}\.\d{3}Z$/, ' UTC').replace('T', ' ');
  const l = LIMIT_NAME[o.reason ?? 'claude'];
  return `${WAIT_MARK}\n${o.who} hit ${l.name} (resets ${o.resets}), so it waits and runs again at ${at}: wait ${o.wait} of ${MAX_WAITS} (${l.ticket}). Nothing to do; a restart by hand in the meantime replaces the retry.\n\nRun: ${o.run}`;
}

/** The wait workflow failed: the run never started again, so the subject stops for the Project Manager (ADR-0010 decision 1). */
export function waitFailedComment(o: { pm: string; p: WaitPayload; run: string; repo?: string }): string {
  const review = o.p.workflow === 'review.yml';
  const what = review ? `The \`Agent review\` of pull request #${o.p.subject}` : `The ${o.p.mode} run on #${o.p.subject}`;
  // #374: a pull request's label changes reach no forwarder (only `issues`
  // events do), so taking `needs-human` off restarts nothing for a review.
  const restart = review
    ? `Start it by hand: run the Agent review workflow${o.repo ? ` (https://github.com/${o.repo}/actions/workflows/review.yml)` : ''} with pull request number ${o.p.subject}.`
    : 'Start it by hand, or take `needs-human` off to restart it.';
  return `${WAIT_MARK}\n@${o.pm}, ${what.charAt(0).toLowerCase() + what.slice(1)} waited for ${LIMIT_NAME[o.p.reason ?? 'claude'].name}, but the wait failed, so it didn't run again (${LIMIT_NAME[o.p.reason ?? 'claude'].ticket}). ${restart}\n\nRun: ${o.run}`;
}

/**
 * #374: the runs the newer-run check reads, only those created since the
 * waiting run was (GitHub's `created` filter), so a busy review.yml can't push
 * a newer run of the same subject past the first 100 during a long wait.
 */
export const newerRunsPath = (workflow: string, createdAt: string) => `/actions/workflows/${workflow}/runs?created=${encodeURIComponent(`>=${createdAt}`)}&per_page=100`;

/** The base64 job output a close-out step writes for the workflow's wait job. */
export const encodeWait = (p: WaitPayload) => Buffer.from(JSON.stringify(p)).toString('base64');

/** The wait workflow's run-name: `Usage limit wait: <what> #<n>`, so a waiting review reads as in flight to the sweep. */
export const WAIT_WORKFLOW = 'usage-limit-wait.yml';
export function waitRunPull(title: string | null | undefined): number | null {
  const m = (title ?? '').match(/^Usage limit wait: Agent review #(\d+)$/);
  return m ? Number(m[1]) : null;
}
