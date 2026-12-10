// The Reviewer's rules (#24, ADR-0009), as pure functions with no network, so
// tests/site-agents-review.spec.ts can run them on fixtures. The scripts that
// call them, all from .github/workflows/review.yml:
//
//   review-sweep.ts    sweep job    on CI and Policy finishes (#325, #576) and a 15-minute schedule, starts reviews workflow_run missed (#219)
//   review-gate.ts     gate job     which pull request, red checks, the one CI retry (Q7)
//   review-context.ts  review job   the Reviewer's pre-filtered prompt file
//   verdict.ts         verdict job  validates the output, posts `Agent review`, wakes or escalates

import { PROJECT_MANAGER, BOT, roleTitle } from './engine.ts';
import { GREP_RULE } from './grep-rule.ts';
import { skillRules } from './skills.ts';
import { CLOUDFLARE_PAGES } from './preview-retry.ts';

export const AGENT_REVIEW = 'Agent review';
export const REBASE = 'Rebase';
/** The App that alone posts `Agent review` and `Rebase` (decision 4). */
export const BOT_APP = 'chesamel-bot';
/** Whose pull requests the Reviewer reviews (Q1, decision 16). */
export const REVIEWED_AUTHORS = [PROJECT_MANAGER, BOT] as const;
/** Fix rounds before `needs-human` (decision 8, Q2). */
export const MAX_ROUNDS = 2;
/** The review job's caps (Q4). */
export const REVIEW_MAX_TURNS = 80;
export const REVIEW_TIMEOUT_MINUTES = 30;
/** The checks that must be green before the model runs (Q1). */
export const CI_CHECKS = ['Build and test', 'URL parity on Preview', 'Cloudflare Pages'] as const;
/** The one check a branch behind `main` can fail for work it didn't do (#221 Q10). */
export const URL_PARITY = 'URL parity on Preview';
export const POLICY_CHECK = 'Policy check';
/**
 * #377: `Policy check` counts only from chesamel-bot, the App the ruleset
 * requires it from. One posted with GITHUB_TOKEN before #377 (GitHub
 * Actions) is ignored, so a stale one never hides or overrides the new one.
 */
export const fromPolicySource = (c: { name: string; app?: { slug: string } | null }) => c.name !== POLICY_CHECK || c.app?.slug === BOT_APP;
/** Marks a `Policy check` failure that only the Project Manager's approval clears (#16). Kept in step with .github/policy/policy.ts. */
export const APPROVAL_ONLY_MARKER = '<!-- policy-check: approval-only -->';
/** Marks a `Policy check` that couldn't run (#371). Kept in step with .github/policy/policy.ts. */
export const COULD_NOT_RUN_MARKER = '<!-- policy-check: could-not-run -->';

// ---------------------------------------------------------------------------
// The verdict and its schema (Q1)

/** #789: the `cause` of a problem already on `main` that the pull request doesn't add or change. */
export const ON_MAIN = 'on-main';

export interface Finding {
  severity: 'blocking' | 'note';
  file: string;
  line: number;
  rule: string;
  problem: string;
  fix: string;
  /**
   * `design-brief` when the Developer followed the Design Brief and the Brief disagrees with live (#25 Q1, decision 34);
   * `on-main` when the problem is already on `main` on lines the pull request doesn't add or change (#789: always a
   * note, and it goes to the one cleanup ticket); else `work`.
   */
  cause: 'work' | 'design-brief' | 'on-main';
}
export interface Verdict {
  verdict: 'pass' | 'send_back';
  summary: string;
  findings: Finding[];
  /** #171 Q3: the Required step the Reviewer couldn't do, and its error. Present means `blocked`, whatever `verdict` says. */
  blocked?: { step: string; error: string };
}

/** The subset of JSON Schema that review-verdict.schema.json uses. */
export interface Schema {
  type?: 'object' | 'array' | 'string' | 'integer' | 'number' | 'boolean';
  enum?: unknown[];
  required?: string[];
  properties?: Record<string, Schema>;
  additionalProperties?: boolean;
  items?: Schema;
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maxItems?: number;
}

const KNOWN = new Set(['$comment', 'type', 'enum', 'required', 'properties', 'additionalProperties', 'items', 'minLength', 'maxLength', 'minimum', 'maxItems']);

/** Problems found validating `value` against `schema`; empty when it matches. Unknown keywords are refused, so the schema can't silently outgrow this checker. */
export function schemaProblems(value: unknown, schema: Schema, at = '$'): string[] {
  const unknown = Object.keys(schema).filter((k) => !KNOWN.has(k));
  if (unknown.length) return [`${at}: the schema uses ${unknown.join(', ')}, which this checker doesn't support`];
  const out: string[] = [];
  const typeOk: Record<string, (v: unknown) => boolean> = {
    object: (v) => typeof v === 'object' && v !== null && !Array.isArray(v),
    array: Array.isArray,
    string: (v) => typeof v === 'string',
    integer: Number.isInteger,
    number: (v) => typeof v === 'number' && Number.isFinite(v),
    boolean: (v) => typeof v === 'boolean',
  };
  if (schema.type && !typeOk[schema.type](value)) return [`${at}: expected ${schema.type}`];
  if (schema.enum && !schema.enum.includes(value)) out.push(`${at}: must be one of ${schema.enum.map((e) => JSON.stringify(e)).join(', ')}`);
  if (typeof value === 'string') {
    if (schema.minLength != null && value.length < schema.minLength) out.push(`${at}: shorter than ${schema.minLength}`);
    if (schema.maxLength != null && value.length > schema.maxLength) out.push(`${at}: longer than ${schema.maxLength}`);
  }
  if (typeof value === 'number' && schema.minimum != null && value < schema.minimum) out.push(`${at}: below ${schema.minimum}`);
  if (Array.isArray(value)) {
    if (schema.maxItems != null && value.length > schema.maxItems) out.push(`${at}: more than ${schema.maxItems} items`);
    if (schema.items) value.forEach((v, i) => out.push(...schemaProblems(v, schema.items!, `${at}[${i}]`)));
  }
  if (schema.type === 'object') {
    const obj = value as Record<string, unknown>;
    for (const key of schema.required ?? []) if (!(key in obj)) out.push(`${at}: missing ${key}`);
    for (const [key, v] of Object.entries(obj)) {
      const sub = schema.properties?.[key];
      if (sub) out.push(...schemaProblems(v, sub, `${at}.${key}`));
      else if (schema.additionalProperties === false) out.push(`${at}: unexpected ${key}`);
    }
  }
  return out;
}

export type ParsedVerdict = { ok: true; verdict: Verdict; outcome: 'pass' | 'send-back' | 'blocked' } | { ok: false; problem: string };

/**
 * Reads the Reviewer's output. Anything that isn't JSON matching the schema is
 * a failed run, never a pass (Q1). Any `blocking` finding is a send-back,
 * whatever `verdict` says; `note`s never block.
 */
export function parseVerdict(raw: string | null | undefined, schema: Schema): ParsedVerdict {
  if (!raw || !raw.trim()) return { ok: false, problem: 'the Reviewer gave no output' };
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return { ok: false, problem: 'the Reviewer’s output is not JSON' };
  }
  const problems = schemaProblems(value, schema);
  if (problems.length) return { ok: false, problem: `the Reviewer’s output doesn't match the schema: ${problems.slice(0, 5).join('; ')}` };
  const given = value as Verdict;
  // #789: a problem already on main is never the pull request's to fix, so an `on-main` finding is always a note.
  const demoted = given.findings.some((f) => f.cause === ON_MAIN && f.severity === 'blocking');
  const verdict: Verdict = { ...given, findings: given.findings.map((f) => (f.cause === ON_MAIN ? { ...f, severity: 'note' } : f)) };
  // #171 Q3: a Reviewer that couldn't do a Required step never passes.
  if (verdict.blocked) return { ok: true, verdict, outcome: 'blocked' };
  const blocking = verdict.findings.some((f) => f.severity === 'blocking');
  // A send_back whose only blocking findings were on main passes (#789); one with no blocking finding at all still sends back.
  const sendBack = blocking || (verdict.verdict === 'send_back' && !demoted);
  return { ok: true, verdict, outcome: sendBack ? 'send-back' : 'pass' };
}

// ---------------------------------------------------------------------------
// Red checks (Q2, Q7, Q8)

export interface CheckRun {
  name: string;
  status: string;
  conclusion: string | null;
  summary?: string | null;
  app?: string;
  /** The check run's `external_id`: on a `Policy check`, its Policy workflow run's id (#371). */
  externalId?: string | null;
  /** When the check run finished (`completed_at`): the sweep compares the `Policy check`'s with the review's (#805). */
  completedAt?: string | null;
}

const RED = ['failure', 'cancelled', 'timed_out', 'action_required', 'startup_failure', 'stale'];

/**
 * Why a head commit is red, from its latest check runs, or [] when it isn't.
 * A `Policy check` failure that only waits for the Project Manager's approval
 * is never red (#16); any other `Policy check` failure is (Q8).
 */
export function redReasons(checks: CheckRun[]): string[] {
  const reasons: string[] = [];
  for (const name of [...CI_CHECKS, POLICY_CHECK]) {
    const run = checks.find((c) => c.name === name);
    if (!run || run.status !== 'completed' || !RED.includes(run.conclusion ?? '')) continue;
    if (name === POLICY_CHECK && (run.summary ?? '').includes(APPROVAL_ONLY_MARKER)) continue;
    reasons.push(`\`${name}\` is ${run.conclusion}`);
  }
  return reasons;
}

/** Whether the three CI checks are all green (Q1): only then does the model run. */
export const ciGreen = (checks: CheckRun[]) => CI_CHECKS.every((name) => checks.find((c) => c.name === name)?.conclusion === 'success');

/** Cloudflare's Preview check, required by name only (any App may post it). */
export { CLOUDFLARE_PAGES };

/**
 * #1063 decision 2: a head whose pull request changes nothing on the website
 * needs no Preview, so Cloudflare's own `Cloudflare Pages` (missing, skipped,
 * still queued or red) doesn't count: a green one, chesamel-bot's, stands in.
 * The gate and the sweep read the checks through this; the gate's `pages` job
 * then posts that green check, so the ruleset sees it too.
 */
export function withoutPreview(checks: CheckRun[]): CheckRun[] {
  return [...checks.filter((c) => c.name !== CLOUDFLARE_PAGES), { name: CLOUDFLARE_PAGES, status: 'completed', conclusion: 'success', summary: '' }];
}

// ---------------------------------------------------------------------------
// A Policy check that couldn't run (#371)

/** The Policy workflow run a could-not-run check names, as the gate and the sweep read it. */
export interface PolicyRun {
  id: number;
  attempt: number;
  /** `unreadable` when GitHub wouldn't say (#371 review note): the gate and the sweep wait, never count it red. */
  status: string;
  /** When the run last changed, for the sweep's grace. */
  updatedAt?: string;
}

/** A Policy run GitHub wouldn't answer for, so nothing counts until a later sweep can read it. */
export const unreadablePolicyRun = (id: number): PolicyRun => ({ id, attempt: 0, status: 'unreadable' });

/** The head's `Policy check` when it couldn't run (marked, failed), else null. */
export function couldNotRunPolicy(checks: CheckRun[]): CheckRun | null {
  const c = checks.find((x) => x.name === POLICY_CHECK);
  return c && c.status === 'completed' && c.conclusion === 'failure' && (c.summary ?? '').includes(COULD_NOT_RUN_MARKER) ? c : null;
}

/** The Policy run id a check carries in `external_id`, or null. */
export const policyRunId = (c: CheckRun | null | undefined) => (/^\d+$/.test(c?.externalId ?? '') ? Number(c!.externalId) : null);

export type PolicyAction = { do: 'retry-policy'; run: number } | { do: 'wait-policy'; why: string } | null;

/**
 * #371: what a could-not-run `Policy check` asks of the gate and the sweep
 * before anything counts. Its run still going (a re-run): wait. Its first
 * attempt: re-run its failed jobs once, as Q7 does for CI, and post no
 * `Agent review`. A later attempt that still couldn't run, or a run that
 * can't be read: null, and it counts red as before. Not could-not-run: null.
 */
export function policyAction(checks: CheckRun[], run: PolicyRun | null): PolicyAction {
  const c = couldNotRunPolicy(checks);
  if (!c || !run || run.id !== policyRunId(c)) return null;
  if (run.status === 'unreadable') return { do: 'wait-policy', why: `its \`Policy check\` couldn't run and GitHub wouldn't say how its run ${run.id} stands; a later sweep tries again` };
  if (run.status !== 'completed') return { do: 'wait-policy', why: `its \`Policy check\` couldn't run and its re-run (run ${run.id}, attempt ${run.attempt}) is still ${run.status}` };
  if (run.attempt === 1) return { do: 'retry-policy', run: run.id };
  return null;
}

/** Q7: a red CI run's first attempt is re-run once; only a red retry counts. */
export const shouldRetry = (ciConclusion: string, attempt: number, manual: boolean) => !manual && ciConclusion !== 'success' && attempt === 1;

/**
 * #474: whether a failed `POST /actions/runs/<id>/rerun-failed-jobs` means the
 * run is already re-running. The gate and a sweep (or two sweeps) can both see
 * attempt 1 at once and both ask; GitHub refuses the second while the run is
 * in progress with HTTP 403 and "This workflow is already running" (GitHub's
 * answer to a re-run of a run that hasn't finished, as Octokit and `gh run
 * rerun` report it; not yet seen in this repo's own logs). That counts as
 * done, as alreadyBlocks() does for a duplicate blocker (#306). Anything else,
 * a 403 "Resource not accessible by integration" included, is a real failure.
 */
export function alreadyRerunning(e: unknown): boolean {
  if (!e || typeof e !== 'object') return false;
  const { status: code, message } = e as { status?: unknown; message?: unknown };
  return code === 403 && typeof message === 'string' && message.includes('already running');
}

// ---------------------------------------------------------------------------
// The sweep (#219)

/** How often the sweep runs; kept in step with review.yml's `cron`. */
export const SWEEP_CRON = '7,22,37,52 * * * *';

/**
 * Minutes after CI finishes before the sweep acts on it (#325). The sweep also
 * runs on every finished CI run, so without this it would race the review that
 * same event is starting, and start a second one.
 */
export const SWEEP_GRACE_MINUTES = 10;

/**
 * Every review run's title names its pull request (review.yml's `run-name`):
 * `Agent review: #12`, `Agent review: #12 by hand`, `Agent review: #12 swept`,
 * `Agent review: #12 again` for a head a fix run left unchanged (#793), and
 * `Agent review: #12 preview` for a missing Preview's next step (#1226).
 * The sweep's own runs are `Agent review: sweep`. Returns the number, or null.
 */
export function reviewRunPull(title: string | null | undefined): number | null {
  const m = (title ?? '').match(/^Agent review: #(\d+)(?: by hand| swept| again| preview)?$/);
  return m ? Number(m[1]) : null;
}

/** One open pull request, as the sweep sees it on its head commit. */
export interface SweepPull {
  number: number;
  author: string;
  fork: boolean;
  /** The latest CI run for the head commit, or null when CI hasn't run on it. */
  ci: { id: number; status: string; conclusion: string | null; attempt: number; finishedAt?: string } | null;
  /** chesamel-bot has posted `Agent review` on the head commit. */
  reviewed: boolean;
  /**
   * #454: every `Agent review` chesamel-bot posted on the head is a "didn't run"
   * one (a required check was red), so the head has no real review yet.
   */
  didntRun?: boolean;
  /** A review run for this pull request is queued or running. */
  running: boolean;
  /** The head commit's latest check runs. */
  checks: CheckRun[];
  /** #371: the Policy run the head's `Policy check` names, read only when it couldn't run or CI finished within the grace. */
  policyRun?: PolicyRun | null;
  /** #805: the newest `Agent review` chesamel-bot posted on the head, or null. */
  review?: { conclusion: string | null; completedAt?: string | null } | null;
  /**
   * #819: a red first CI attempt's `URL parity on Preview` stopped on the marked
   * Preview timeout (#791, previewTimedOut in preview-retry.ts). Read only for a
   * red first attempt the sweep would re-run; unreadable is false (a plain re-run).
   */
  previewTimedOut?: boolean;
  /**
   * #1063 decision 5: a later CI attempt (2 on) ended red only because the
   * Preview wait ran out (onlyPreviewTimedOut). Never reviewed, never a fix
   * round: preview-late.yml re-runs CI once Cloudflare's check finishes.
   */
  previewDown?: boolean;
  /**
   * #1063 decision 2: the pull request changes nothing on the website, so its checks are read through withoutPreview.
   * #1255: also true for a website head Cloudflare skipped whose commit below it with the same website has its
   * green Preview (previewBelow in preview-retry.ts), which counts for the head.
   */
  previewFree?: boolean;
  /** #1226: the pull request is labelled `agent-pr`, so a missing Preview may get a `rebase` run. */
  agentPr?: boolean;
  /**
   * #1226: the head's missing-Preview steps so far, from chesamel-bot's marked
   * comments on the pull request (missingState). Read only when previewMissing
   * holds; null when they couldn't be read, so the sweep does nothing then.
   */
  missing?: MissingState | null;
}

export type SweepAction =
  | { do: 'review' }
  | { do: 'retry'; run: number }
  | { do: 'retry-preview'; run: number }
  | { do: 'missing-preview'; step: MissingStep }
  | { do: 'retry-policy'; run: number }
  | { do: 'recheck-policy'; since: string }
  /**
   * `recheckAt` (#1030): set only on a skip for the grace whose head would be
   * reviewed once the grace ends, as the time (ms) it ends. The sweep then
   * waits and looks at that head once more (recheckWait).
   */
  | { do: 'skip'; why: string; recheckAt?: number };

/** #1030: how long after the last grace ends the sweep looks again, so the head is past it. */
export const RECHECK_MARGIN_MS = 5_000;

/**
 * #1030: how long the sweep waits before it looks once more at the heads it
 * skipped only for the grace (each skip's `recheckAt`), or null when there are
 * none. On 8 Dec six heads whose CI went green on a re-run sat on a "didn't
 * run" `Agent review` for about 90 minutes: their CI finish woke the sweep
 * inside the grace, and nothing woke it again. The wait ends after the last
 * grace, plus RECHECK_MARGIN_MS, and is never longer than the grace itself
 * (plus the margin), so the job stays far inside its timeout.
 */
export function recheckWait(actions: SweepAction[], now = Date.now()): number | null {
  const at = actions.map((a) => (a.do === 'skip' ? a.recheckAt : undefined)).filter((t): t is number => typeof t === 'number');
  if (!at.length) return null;
  return Math.min(Math.max(Math.max(...at) - now, 0), SWEEP_GRACE_MINUTES * 60_000) + RECHECK_MARGIN_MS;
}

/**
 * #805: a head with a green `Agent review` whose newest `Policy check` isn't
 * green and finished before that review. review.yml's "Re-run the Policy
 * check" job starts the Policy check again after every verdict, so it can
 * read the review and clear its waits (#430); when that start fails fast on
 * the job token, or the verdict job fails after posting, nothing else re-runs
 * it. The sweep then starts it by `workflow_dispatch`, once per head: the
 * sweep script skips the head when a Policy run for the pull request was
 * started since the review (policyRecheckedSince). `since` is the review's
 * finish. Null when none of this applies, so the sweep goes on as before.
 */
export function stalePolicyAction(p: SweepPull, now = Date.now()): SweepAction | null {
  const review = p.review;
  if (!review || review.conclusion !== 'success' || !review.completedAt) return null;
  const policy = p.checks.find((c) => c.name === POLICY_CHECK);
  if (!policy || policy.status !== 'completed' || policy.conclusion === 'success' || !policy.completedAt) return null;
  if (Date.parse(policy.completedAt) >= Date.parse(review.completedAt)) return null;
  if (p.running) return { do: 'skip', why: 'its `Policy check` finished before its green `Agent review`, and a review run (which re-runs it) is already queued or running' };
  if (now - Date.parse(review.completedAt) < SWEEP_GRACE_MINUTES * 60_000)
    return { do: 'skip', why: `its \`Policy check\` finished before its green \`Agent review\`, which finished under ${SWEEP_GRACE_MINUTES} minutes ago: the review's own Policy re-run may still be starting` };
  return { do: 'recheck-policy', since: review.completedAt };
}

/**
 * #805: whether a Policy run for pull request `pr` was started since `since`
 * (the green review's finish), from policy.yml's `workflow_dispatch` runs:
 * review.yml's re-run, production-hold.yml's, an approval's relay or an earlier
 * sweep's. Any status counts, so the sweep starts it at most once per head.
 */
export function policyRecheckedSince(runs: { display_title: string; created_at: string }[], pr: number, since: string): boolean {
  return runs.some((r) => r.display_title === `Policy: #${pr}` && Date.parse(r.created_at) >= Date.parse(since));
}

/**
 * What the sweep does for one open pull request (#219): the gate's rules, so a
 * swept pull request is treated as one reached by `workflow_run`. Only the
 * Project Manager's and chesamel-bot's own pull requests (Q1). Never a second
 * review on a head that already has `Agent review` or a run in flight. A red
 * first CI attempt is re-run once (Q7), and one whose Preview wait ran out
 * (#791) goes to the gate's Preview retry instead (`retry-preview`, #819: the
 * sweep starts review.yml with `sweep: true`, whose gate hands it to the
 * `preview-retry` job); otherwise `review` when the gate would
 * say `review` or `red`, so a head still waiting on a check is left for the
 * next sweep instead of starting a run that only skips.
 */
export function sweepAction(p: SweepPull, now = Date.now()): SweepAction {
  if (!(REVIEWED_AUTHORS as readonly string[]).includes(p.author)) return { do: 'skip', why: `opened by ${p.author}: not reviewed (Q1)` };
  if (p.fork) return { do: 'skip', why: 'comes from a fork' };
  if (p.reviewed && !p.didntRun) return stalePolicyAction(p, now) ?? { do: 'skip', why: 'already has `Agent review` on its head' };
  if (p.running) return { do: 'skip', why: 'a review run is already queued or running' };
  if (!p.ci) return { do: 'skip', why: 'CI has not run on its head' };
  if (p.ci.status !== 'completed') return { do: 'skip', why: `CI is ${p.ci.status}` };
  // #371: a Policy check re-run once, finished after CI did, already settled what CI's own gate did, so its finish
  // needs no grace. A CI run that finished later (a Q7 re-run, say) keeps its grace.
  const policyRetried =
    !!p.policyRun &&
    p.policyRun.attempt > 1 &&
    p.policyRun.status === 'completed' &&
    p.policyRun.id === policyRunId(p.checks.find((c) => c.name === POLICY_CHECK)) &&
    !!p.policyRun.updatedAt &&
    !!p.ci.finishedAt &&
    Date.parse(p.policyRun.updatedAt) > Date.parse(p.ci.finishedAt);
  if (!policyRetried && p.ci.finishedAt && now - Date.parse(p.ci.finishedAt) < SWEEP_GRACE_MINUTES * 60_000) {
    const why = `CI finished under ${SWEEP_GRACE_MINUTES} minutes ago: its own review may still be starting`;
    // #1030: the CI finish that woke this sweep may be the last event for a while, so a head that would be
    // reviewed once the grace ends says when; the sweep waits and looks once more. Anything else gets no time: a
    // head still skipped then (a red check under a didn't-run review, an unfinished Policy check) waits for its
    // next event, and a red first attempt's one re-run stays the gate's, as before.
    const recheckAt = Date.parse(p.ci.finishedAt) + SWEEP_GRACE_MINUTES * 60_000;
    return sweepAction(p, recheckAt).do === 'review' ? { do: 'skip', why, recheckAt } : { do: 'skip', why };
  }
  if (shouldRetry(p.ci.conclusion ?? '', p.ci.attempt, false)) return p.previewTimedOut ? { do: 'retry-preview', run: p.ci.id } : { do: 'retry', run: p.ci.id };
  // #1063: a later attempt red only on the Preview wait waits for Cloudflare. Its own check finished on the head
  // means preview-late.yml's re-run was missed, so the sweep re-runs CI; else nothing, and never a review.
  if (p.previewDown) {
    const cf = p.checks.find((c) => c.name === CLOUDFLARE_PAGES && c.app !== BOT_APP);
    if (cf?.status === 'completed') return { do: 'retry', run: p.ci.id };
    return missingPreviewAction(p, now) ?? { do: 'skip', why: "CI's Preview wait ran out again and Cloudflare hasn't finished: CI re-runs when it does (#1063), never a fix round" };
  }
  if (p.previewFree) p = { ...p, checks: withoutPreview(p.checks) };
  const policy = policyAction(p.checks, p.policyRun ?? null);
  if (policy?.do === 'wait-policy') return { do: 'skip', why: policy.why };
  if (policy?.do === 'retry-policy') return policy;
  // #1226: nothing red, but no `Cloudflare Pages` check at all 30 minutes after CI finished: without this the head
  // waits for a check that may never come (#1146 held a slot all night).
  if (!redReasons(p.checks).length) {
    const missing = missingPreviewAction(p, now);
    if (missing) return missing;
  }
  // #454: a head whose only `Agent review` didn't run is reviewed once every required check is green, as the
  // gate counts green (an approval-only `Policy check` isn't red), and its `Policy check` has finished. Until
  // then it waits, so the sweep never posts a second "didn't run" review on the same red.
  if (p.reviewed && p.didntRun) {
    const reasons = redReasons(p.checks);
    if (reasons.length) return { do: 'skip', why: `its \`Agent review\` didn't run and a required check is still red: ${reasons.join('; ')}` };
    if (!ciGreen(p.checks)) return { do: 'skip', why: "its `Agent review` didn't run and the CI checks aren't all green yet" };
    if (p.checks.find((c) => c.name === POLICY_CHECK)?.status !== 'completed') return { do: 'skip', why: "its `Agent review` didn't run and its `Policy check` hasn't finished" };
    return { do: 'review' };
  }
  if (redReasons(p.checks).length || ciGreen(p.checks)) return { do: 'review' };
  return { do: 'skip', why: "the CI checks aren't all finished yet" };
}

// ---------------------------------------------------------------------------
// A Preview that never posts (#1226)
//
// #1146 sat about 15 hours with no `Cloudflare Pages` check on its head at all,
// so nothing reviewed or retried it. The sweep now takes such a head (its CI
// finished MISSING_PREVIEW_MINUTES ago or more, and it needs a Preview) through
// three steps, each once per head, each started by review.yml (`missing_preview`
// input) and recorded as one of chesamel-bot's marked comments on the pull
// request, which is how the next sweep knows where the head stands:
//
//   retry   the `preview-retry` job asks Cloudflare to retry the commit's Preview
//   rebase  still none 30 minutes later, on an `agent-pr` pull request: the
//           ticket's Role merges `main` in (kind `rebase`, never a fix round),
//           so a new head gets a new Preview
//   report  still none 30 minutes after that on the rebase head (or after the
//           retry, on a pull request that isn't `agent-pr`): one comment
//           @mentioning the Project Manager, and on an `agent-pr` pull request
//           `needs-human` on the ticket and the pull request
//
// The rebase head gets its own retry first (once per head), so its report comes
// 30 minutes after that retry.

/** How long after CI finished, and after each step, the sweep waits for `Cloudflare Pages`. */
export const MISSING_PREVIEW_MINUTES = 30;
/** The gate's `go` for a missing Preview's next step. */
export const MISSING_PREVIEW = 'missing-preview';
export const MISSING_STEPS = ['retry', 'rebase', 'report'] as const;
export type MissingStep = (typeof MISSING_STEPS)[number];
export const isMissingStep = (s: string): s is MissingStep => (MISSING_STEPS as readonly string[]).includes(s);

/** The first line of each step's comment: the step and the head it was taken on. */
export const missingMarker = (step: MissingStep, sha: string) => `<!-- missing-preview: ${step} ${sha} -->`;
const MARKER = /^<!-- missing-preview: (retry|rebase|report) ([0-9a-f]{40}) -->/;

export interface MissingMark {
  step: MissingStep;
  sha: string;
  at: string;
}

/** The marked steps in a pull request's comments: chesamel-bot's only, so nobody else can fake or skip one. */
export function missingMarks(comments: { user: { login: string } | null; body: string | null; created_at: string }[]): MissingMark[] {
  return comments.flatMap((c) => {
    if (c.user?.login !== BOT) return [];
    const m = (c.body ?? '').match(MARKER);
    return m ? [{ step: m[1] as MissingStep, sha: m[2], at: c.created_at }] : [];
  });
}

/** Whether the head needs its first parent read: a rebase was marked on another head, which may be that parent. */
export const needsParent = (marks: MissingMark[], head: string) => marks.some((m) => m.step === 'rebase' && m.sha !== head);

export interface MissingState {
  /** When the head's Preview retry was marked, or null. */
  retriedAt: string | null;
  /** This head is the rebase head: a rebase was marked on it (the merge changed nothing) or on its first parent (the merge's new head). */
  rebased: boolean;
  /** When a rebase was marked on this head itself (the merge pushed nothing), or null. */
  rebasedAt: string | null;
  /** The head's report was posted: nothing more happens on it. */
  reported: boolean;
}

/** Where `head` stands, from the marks and its first parent (null when unknown or not read). */
export function missingState(marks: MissingMark[], head: string, parent: string | null): MissingState {
  const on = (step: MissingStep, sha: string) => marks.filter((m) => m.step === step && m.sha === sha).map((m) => m.at).sort();
  const rebasedHere = on('rebase', head);
  return {
    retriedAt: on('retry', head)[0] ?? null,
    rebased: rebasedHere.length > 0 || (!!parent && on('rebase', parent).length > 0),
    rebasedAt: rebasedHere[0] ?? null,
    reported: on('report', head).length > 0,
  };
}

/**
 * The head waits on a Preview that may never come: CI finished
 * MISSING_PREVIEW_MINUTES ago or more, the head has no `Cloudflare Pages` check
 * at all (Cloudflare's or chesamel-bot's), and the pull request needs a Preview
 * (not previewFree, which also covers #1255's Preview below the head).
 */
export function previewMissing(p: SweepPull, now = Date.now()): boolean {
  if (!p.ci || p.ci.status !== 'completed' || !p.ci.finishedAt) return false;
  if (p.previewFree) return false;
  if (p.checks.some((c) => c.name === CLOUDFLARE_PAGES)) return false;
  return now - Date.parse(p.ci.finishedAt) >= MISSING_PREVIEW_MINUTES * 60_000;
}

/** The head's next missing-Preview step, a skip while it waits, or null when its Preview isn't missing. */
export function missingPreviewAction(p: SweepPull, now = Date.now()): SweepAction | null {
  if (!previewMissing(p, now)) return null;
  const m = p.missing;
  if (!m) return { do: 'skip', why: "no `Cloudflare Pages` check, but its pull request's comments couldn't be read: the next sweep tries again (#1226)" };
  if (m.reported) return { do: 'skip', why: 'no `Cloudflare Pages` check, and the Project Manager was already told: it waits for them (#1226)' };
  if (!m.retriedAt) return { do: 'missing-preview', step: 'retry' };
  const since = Math.max(Date.parse(m.retriedAt), m.rebasedAt ? Date.parse(m.rebasedAt) : 0);
  if (now - since < MISSING_PREVIEW_MINUTES * 60_000)
    return { do: 'skip', why: `no \`Cloudflare Pages\` check yet; its last step was under ${MISSING_PREVIEW_MINUTES} minutes ago (#1226)` };
  if (p.agentPr && !m.rebased) return { do: 'missing-preview', step: 'rebase' };
  return { do: 'missing-preview', step: 'report' };
}

/**
 * The comment each step posts on the pull request, its marker first. Only the
 * report @mentions the Project Manager. `ticket` is set only when the pull
 * request is `agent-pr` with a ticket (the rebase and the label then apply).
 */
export function missingComment(o: { step: MissingStep; sha: string; ticket: number | null; run: string; retry?: string }): string {
  const short = o.sha.slice(0, 7);
  const lead = `${missingMarker(o.step, o.sha)}\nCloudflare posted no \`Cloudflare Pages\` check on ${short}`;
  if (o.step === 'retry') {
    const next = o.ticket
      ? `If there is still none ${MISSING_PREVIEW_MINUTES} minutes from now, the ticket's Role merges \`main\` in, so a new head gets a new Preview (not a fix round).`
      : `If there is still none ${MISSING_PREVIEW_MINUTES} minutes from now, the Project Manager is told here.`;
    return `${lead} ${MISSING_PREVIEW_MINUTES} minutes or more after CI finished, so the sweep asked Cloudflare to retry that commit's Preview${o.retry ? ` (the retry job ended ${o.retry})` : ''}. ${next}\n\nRun: ${o.run} (#1226)`;
  }
  if (o.step === 'rebase')
    return `${lead}, still, ${MISSING_PREVIEW_MINUTES} minutes after the retry. The ticket's Role now merges \`main\` into this pull request (mode \`rebase\`, not a fix round), so a new head gets a new Preview. If that head gets none either, the Project Manager is told here.\n\nRun: ${o.run} (#1226)`;
  const restart = o.ticket ? ` \`needs-human\` is on #${o.ticket} and this pull request: take it off #${o.ticket}, or comment there, to restart it.` : '';
  return `${lead}\n@${PROJECT_MANAGER}, this pull request's Preview never posted: Cloudflare still has no \`Cloudflare Pages\` check on ${short}, after a retry${o.ticket ? ' and a merge of `main`' : ''}, so it can't be reviewed or merged.${restart}\n\nRun: ${o.run} (#1226)`;
}

// ---------------------------------------------------------------------------
// Rounds (Q2, Q3, Q5, Q6, decision 17)

/**
 * What an `Agent review` check run says, read from its title, which only
 * verdict.ts writes (the model's words go in the summary and text, never the title).
 */
export type Outcome = 'pass' | 'send-back' | 'red-check' | 'run-failed' | 'blocked' | 'behind';
export const TITLES: Record<Outcome, string> = {
  pass: 'Passed',
  'send-back': 'Sent back',
  'red-check': 'Red check',
  'run-failed': 'The review run failed',
  /** #171 Q3: the Reviewer couldn't do a Required step. Red, never a fix round. */
  blocked: 'Blocked',
  /** #221: only `URL parity on Preview` is red, and the branch lacks a redirect or URL inventory commit on `main`. */
  behind: 'Behind main',
};
export function outcomeOf(title: string | null | undefined): Outcome | null {
  for (const [outcome, prefix] of Object.entries(TITLES) as [Outcome, string][]) if ((title ?? '').startsWith(prefix)) return outcome;
  return null;
}

/**
 * #454: whether a head's `Agent review` titles (chesamel-bot's only) hold a
 * real review. A "didn't run" one ("A required check is red, so the Reviewer
 * didn't run", titled `Red check`) isn't one, so the sweep and a swept gate
 * still review the head once its checks are green. No titles: false.
 */
export const hasRealReview = (titles: (string | null | undefined)[]) => titles.some((t) => outcomeOf(t) !== 'red-check');

/** #454: chesamel-bot posted `Agent review` on the head, and every one is a "didn't run" one. */
export const onlyDidntRun = (titles: (string | null | undefined)[]) => titles.length > 0 && !hasRealReview(titles);

/** One head commit of the pull request and what was posted on it. */
export interface Head {
  sha: string;
  /** Titles of every `Agent review` chesamel-bot posted on it, any order. */
  reviews: string[];
  /** chesamel-bot posted the neutral `Rebase` check on it (#17, Q7). */
  rebase: boolean;
}

// ---------------------------------------------------------------------------
// A branch behind main's redirects (#221, Q4, Q6, Q10, Q16)
//
// `URL parity on Preview` reads main's URL inventory but requests a Preview
// built from the branch, so a branch missing a commit on main that changed
// `public/_redirects` or `urls/**` fails it for work it didn't do. That red is
// no fix round: the ticket's Role merges main in (mode `rebase`) instead.

/** A file whose change on `main` URL parity checks a branch against (Q16). */
export const touchesUrls = (file: string) => file === 'public/_redirects' || file.startsWith('urls/');

/** One commit on `main` that the pull request's head doesn't have, with the files it changed. */
export interface MainCommit {
  sha: string;
  files: string[];
}

/** The commits on `main`, missing from the branch, that touched `public/_redirects` or `urls/**` (Q16: not any commit). */
export const urlCommitsMissing = (missing: MainCommit[]) => missing.filter((c) => c.files.some(touchesUrls)).map((c) => c.sha);

/** Whether `URL parity on Preview` is the only red check (Q10: every other red check keeps counting). */
export const onlyUrlParityRed = (reasons: string[]) => reasons.length > 0 && reasons.every((r) => r.startsWith(`\`${URL_PARITY}\` `));

/**
 * Whether a red head is only behind `main` (#221): an agent pull request whose
 * one red check is URL parity, on a branch missing a commit on `main` that
 * touched redirects or the URL inventory. The guard fires once per head
 * (Q16): if this head already had `Behind main`, its red counts as normal.
 */
export function behindMain(o: { outcome: Outcome; reasons: string[]; agentPr: boolean; urlCommits: string[]; reviewsOnHead: string[] }): boolean {
  if (o.outcome !== 'red-check' || !o.agentPr) return false;
  if (!onlyUrlParityRed(o.reasons) || !o.urlCommits.length) return false;
  return !o.reviewsOnHead.some((t) => outcomeOf(t) === 'behind');
}

// ---------------------------------------------------------------------------
// A fix round that left the head unchanged (#793)
//
// A fix run that only edited the pull request's description, or whose merge
// of `main` was a no-op, pushes no commit. Its Report job starts the review
// again on the same head (review.yml, `unchanged: true`) instead of an empty
// commit re-running CI on an unchanged tree. That review's `Agent review` title
// carries UNCHANGED_MARK, and each marked failure counts as one more fix round,
// so re-reviews of an unchanged head stop at the same cap as any other.

/** Ends the title of an `Agent review` of a head a fix run left unchanged (#793). */
export const UNCHANGED_MARK = ' (head unchanged)';
export const isUnchangedReview = (title: string | null | undefined) => (title ?? '').endsWith(UNCHANGED_MARK);

/**
 * #793: whether the gate treats a review as an unchanged re-review: only when
 * it was started with `unchanged: true` and the head already has
 * chesamel-bot's `Agent review` (any). A head with none gets a normal review.
 */
export const unchangedReReview = (asked: boolean, titlesOnHead: string[]) => asked && titlesOnHead.length > 0;

const counted = (t: string) => ['send-back', 'red-check'].includes(outcomeOf(t) ?? '');

/**
 * Fix rounds used so far, from the `Agent review` history (never labels,
 * which the bot can edit): head commits with a send-back or a red check. A
 * rebase head never counts (decision 17, Q5), nor does a failed review run
 * (Q6) or a head only behind `main`'s redirects (#221). A head counts once however often it was reviewed,
 * plus one for each failed review marked as a re-review of an unchanged head (#793), rebase head or not.
 */
export function roundsUsed(heads: Head[], except?: string): number {
  let rounds = 0;
  for (const h of heads) {
    if (h.sha === except) continue;
    const failures = h.reviews.filter(counted);
    const again = failures.filter(isUnchangedReview).length;
    rounds += (!h.rebase && failures.length > again ? 1 : 0) + again;
  }
  return rounds;
}

/**
 * The rounds before the review now being posted on `sha`. A normal review
 * leaves its own head out (its earlier reviews are the same round). An
 * unchanged re-review (#793) counts the head's earlier failures, since the
 * fix run between them was a round.
 */
export const roundsBefore = (heads: Head[], sha: string, unchanged: boolean) => roundsUsed(heads, unchanged ? undefined : sha);

export type Action =
  | { do: 'none' }
  /** Only the review comment and the check (decision 16, or not an `agent-pr`). */
  | { do: 'comment' }
  /** Start the ticket's Role's fix run (#80 Q67). `round` is null when it isn't counted (a rebase head). */
  | { do: 'wake'; round: number | null }
  /** Start the ticket's Role in mode `rebase` to merge `main` in; never a fix round (#221). */
  | { do: 'rebase' }
  | { do: 'escalate'; why: 'rounds' | 'run' | 'blocked' };

/**
 * What follows a verdict. Only an `agent-pr` pull request wakes its Role
 * or escalates; a send-back on anyone else's only comments (decision 16).
 * After the Project Manager restarts an escalated ticket (Q3), its fix run is
 * the one more round: the next counted failure escalates again.
 */
export function nextAction(o: { outcome: Outcome; agentPr: boolean; rebaseHead: boolean; roundsBefore: number }): Action {
  if (o.outcome === 'pass') return { do: 'none' };
  if (!o.agentPr) return { do: 'comment' };
  if (o.outcome === 'run-failed') return { do: 'escalate', why: 'run' }; // Q4, Q6
  if (o.outcome === 'blocked') return { do: 'escalate', why: 'blocked' }; // #171 Q3: never a fix round
  if (o.outcome === 'behind') return { do: 'rebase' }; // #221 Q4
  if (o.rebaseHead) return { do: 'wake', round: null }; // Q5
  const round = o.roundsBefore + 1;
  return round <= MAX_ROUNDS ? { do: 'wake', round } : { do: 'escalate', why: 'rounds' };
}

// ---------------------------------------------------------------------------
// What the bot posts

/** Model text goes into GitHub as data: no @mentions, no HTML comments that could pass for a marker. */
export const quiet = (s: string) => s.replace(/@/g, '@​').replace(/<!--/g, '&lt;!--');

export function findingsList(findings: Finding[]): string {
  if (!findings.length) return '_No findings._';
  const order = [...findings].sort((a, b) => Number(a.severity === 'note') - Number(b.severity === 'note'));
  return order
    .map((f) => {
      const where = f.file ? ` \`${quiet(f.file)}${f.line ? `:${f.line}` : ''}\`` : '';
      const rule = f.rule ? ` (${quiet(f.rule)})` : '';
      const fix = f.fix ? `\n  Fix: ${quiet(f.fix)}` : '';
      const brief = f.cause === 'design-brief' ? ' [caused by the Design Brief]' : f.cause === ON_MAIN ? ' [already on main: goes to the cleanup ticket, #789]' : '';
      return `- **${f.severity}**${brief}${where}${rule}: ${quiet(f.problem)}${fix}`;
    })
    .join('\n');
}

export interface Posted {
  conclusion: 'success' | 'failure';
  title: string;
  summary: string;
  comment: string;
}

/** The `Agent review` check run and the one review comment, for each outcome. */
export function posted(o: {
  outcome: Outcome;
  verdict?: Verdict;
  reasons?: string[];
  problem?: string;
  /** For `behind`: the commits on `main` the branch is missing that touched redirects or `urls/**` (#221). */
  urlCommits?: string[];
  /** #793: a review of a head a fix run left unchanged: its title is marked, and a failure counts as a fix round. */
  unchanged?: boolean;
  action: Action;
  run: string;
  role?: string | null;
}): Posted {
  const title = TITLES[o.outcome];
  // #80 Q67: the ticket's own Role works the fix round.
  const who = `The ${roleTitle(o.role || 'developer')}`;
  const next =
    o.action.do === 'wake'
      ? o.action.round
        ? `${who} is starting fix round ${o.action.round} of ${MAX_ROUNDS}.`
        : `${who} is starting a fix run; this head came from merging \`main\` in, so it isn’t one of the fix rounds (decision 17).`
      : o.action.do === 'rebase'
        ? `${who} is starting a rebase run to merge \`main\` in (never a rebase or force-push). This isn’t one of the fix rounds (#221).`
        : o.action.do === 'escalate'
        ? `Labelled \`needs-human\`: the Project Manager decides what happens next.`
          : o.action.do === 'comment' && o.outcome !== 'pass'
            ? 'Nothing is started: only an agent’s pull request (`agent-pr`) gets fix rounds (decision 16).'
            : '';
  let body: string;
  if (o.outcome === 'red-check') body = `A required check is red, so the Reviewer didn't run:\n\n${(o.reasons ?? []).map((r) => `- ${r}`).join('\n')}`;
  else if (o.outcome === 'run-failed') body = `The Reviewer's run didn't give a usable verdict: ${o.problem ?? 'no reason given'}. This is never a pass and never counts as a fix round.`;
  else if (o.outcome === 'blocked') body = blockedBody(o.verdict?.blocked, o.problem);
  else if (o.outcome === 'behind') {
    const commits = (o.urlCommits ?? []).map((s) => `\`${s.slice(0, 7)}\``).join(', ');
    body = `Only \`${URL_PARITY}\` is red, and this branch is missing ${commits || 'a commit'} on \`main\`, which changed \`public/_redirects\` or \`urls/**\`. URL parity compares the Preview, built from this branch, with \`main\`'s URL inventory (#221 Q6), so this red isn't this pull request's work and doesn't count as a fix round. If it is still red on this head, it counts as normal (Q16).`;
  }
  else body = `${quiet(o.verdict!.summary)}\n\n${findingsList(o.verdict!.findings)}`;
  const again = o.unchanged
    ? "The fix run left this head unchanged (it changed no file, only the pull request's description or nothing), so CI wasn't re-run and this review counts as a fix round (#793)."
    : '';
  const text = [body, again, next, `Run: ${o.run}`].filter(Boolean).join('\n\n');
  const plain = o.outcome === 'red-check' ? `${title}: ${(o.reasons ?? []).length} failing` : title;
  return {
    conclusion: o.outcome === 'pass' ? 'success' : 'failure',
    title: o.unchanged ? `${plain}${UNCHANGED_MARK}` : plain,
    summary: text,
    comment: `## ${AGENT_REVIEW}: ${title.toLowerCase()}\n\n${text}`,
  };
}

/**
 * #171 Q3: what a blocked review says. From the model's `blocked` answer, or
 * (`problem`) from the run summary's Required steps refused and never run (Q2).
 */
export function blockedBody(blocked: { step: string; error: string } | undefined, problem?: string): string {
  const what = blocked
    ? `The Reviewer couldn't do the Required step "${quiet(blocked.step.trim())}", so it stopped instead of passing:\n\n${blocked.error.trim().split('\n').map((l) => `> ${quiet(l)}`).join('\n')}`
    : `The Reviewer couldn't do a Required step: ${problem ?? 'no reason given'}`;
  return `${what}\n\nA review that couldn't look is never a pass, and this is never a fix round (#171).`;
}

/** The plain-words comment that @mentions the Project Manager (Q2, Q3, Q4, Q6). */
export function escalation(o: { ticket: number; pr: number; why: 'rounds' | 'run' | 'blocked'; reason: string; run: string }): string {
  const what =
    o.why === 'rounds'
      ? `pull request #${o.pr} still fails review after ${MAX_ROUNDS} fix rounds: ${o.reason}`
      : o.why === 'blocked'
        ? `the Reviewer couldn't do a Required step on pull request #${o.pr} (#171): ${o.reason}`
        : `the Reviewer couldn't finish on pull request #${o.pr}: ${o.reason}`;
  const options =
    o.why === 'rounds'
      ? `You can fix it and merge by hand, or comment guidance here and take \`needs-human\` off: that starts one more fix round with your comment as input (Q3).`
      : `You can re-run the review (Actions, "Agent review", Run workflow, pull request ${o.pr}), or comment guidance here and take \`needs-human\` off to start a fix round with your comment as input.`;
  return `@${PROJECT_MANAGER}, ${what}.\n\n${options}\n\nRun: ${o.run}`;
}

// ---------------------------------------------------------------------------
// The Reviewer's tools (#24 item 2)

/** Reading files, `git diff` and the one measure.mjs command against live and the Preview. A ban wins over an allow. */
export function reviewerTools(preview: string | null) {
  const measure = 'node tools/scripts/measure-live/measure.mjs';
  const allowed = ['Read', 'Glob', 'Grep', GREP_RULE, 'Bash(git diff:*)', 'Bash(git -C pr diff:*)', `Bash(${measure}:*)`];
  // #969, ADR-0016 decision 31: its own skill, `code-review`, from our copy.
  allowed.push(...skillRules('reviewer'));
  if (preview && /^https:\/\/[0-9a-f]{8}\.chesamel\.pages\.dev$/.test(preview)) {
    // #153: flags, since an allow rule never matches past BASE=… in front. The
    // live rule above already allows any arguments; this one documents the
    // Preview form. scripts/measure-live/args.mjs is what limits the sites.
    allowed.push(`Bash(${measure} --base=${preview} --tag=preview:*)`);
  }
  const banned = [
    'Edit',
    'MultiEdit',
    'Write',
    'NotebookEdit',
    'WebFetch',
    'WebSearch',
    'Bash(gh:*)',
    'Bash(git push:*)',
    'Bash(git commit:*)',
    'Bash(git -C pr push:*)',
    'Bash(git -C pr commit:*)',
    'Bash(git diff --output:*)',
    'Bash(git -C pr diff --output:*)',
    'Bash(npm:*)',
    'Bash(npx:*)',
    'Bash(curl:*)',
    'Bash(wget:*)',
  ];
  return { allowed, banned };
}

/** Files in the pull request's checkout that Claude Code could load as instructions or settings; review.yml deletes them before the model runs. */
export const PR_INSTRUCTION_FILES = ['CLAUDE.md', 'CLAUDE.local.md', '.claude', '.mcp.json'];

// ---------------------------------------------------------------------------
// Evidence for facts (#174, ADR-0010 decision 5)
//
// Every factual claim about live, production or how the system works, in a
// handoff, names what it checked or starts with "Unverified:". Code can't tell
// a claim from advice, so this only flags the lines of a pull request's
// `## Handoff` section that carry no source marker; review-context.ts lists
// them in the Reviewer's prompt, and the Reviewer sends back the ones that are
// claims (answered on #174: flag, then the model decides).

const FENCE = /^\s*(```|~~~)/;

/** The `## Handoff` section of a pull request body, without its heading, to the next `## ` heading outside a code block; null when there is none. */
export function handoffSection(body: string | null | undefined): string | null {
  const lines = (body ?? '').split(/\r?\n/);
  const start = lines.findIndex((l) => /^##\s+Handoff\b/i.test(l));
  if (start < 0) return null;
  const out: string[] = [];
  let fenced = false;
  for (const line of lines.slice(start + 1)) {
    if (FENCE.test(line)) fenced = !fenced;
    else if (!fenced && /^##\s/.test(line)) break;
    out.push(line);
  }
  return out.join('\n');
}

/** A link, a markdown link, an issue or pull request number, or an inline `command` or path. */
const SOURCE_MARKERS = [/https?:\/\/\S/, /\]\([^)\s]+\)/, /(^|[^\w&])#\d+\b/, /`[^`\n]+`/];
const EMPTY = /^(none|nothing|n\/a|no gotchas|-|—)?[.!]?$/i;

/** The words of a line without its list or quote marker and emphasis. */
const plainLine = (line: string) =>
  line
    .replace(/^\s*(?:>\s*)*(?:[-*+]|\d+[.)])?\s*/, '')
    .replace(/[*_]/g, '')
    .trim();

/** Whether a line starts with "Unverified:", alone or right after a field label such as "Gotchas:". */
export const isUnverified = (line: string) => {
  const plain = plainLine(line);
  return /^unverified:/i.test(plain) || /^[^:`]{1,40}:\s*unverified:/i.test(plain);
};

/**
 * The lines of the `## Handoff` section with no source marker and no
 * "Unverified:", trimmed, in order: the candidates the Reviewer judges
 * (#174). Headings, code blocks, empty fields ("**Gotchas:** None.") and a
 * field label standing alone above its bullets are skipped.
 */
export function unsourcedHandoffLines(body: string | null | undefined): string[] {
  const section = handoffSection(body);
  if (section == null) return [];
  const out: string[] = [];
  let fenced = false;
  for (const line of section.split('\n')) {
    if (FENCE.test(line)) {
      fenced = !fenced;
      continue;
    }
    if (fenced || /^\s*#/.test(line)) continue;
    const plain = plainLine(line);
    const afterLabel = plain.replace(/^[^:`]{1,40}:\s*/, '');
    if (!plain || EMPTY.test(afterLabel)) continue;
    if (isUnverified(line) || SOURCE_MARKERS.some((m) => m.test(line))) continue;
    out.push(line.trim());
  }
  return out;
}

/** The Reviewer's prompt section listing those lines (#174). */
export function unsourcedSection(body: string | null | undefined): string {
  const heading = '### Handoff lines with no source (#174)';
  if (handoffSection(body) == null) return `${heading}\n\nThe body has no \`## Handoff\` section.`;
  const lines = unsourcedHandoffLines(body);
  if (!lines.length) return `${heading}\n\nEvery line of the \`## Handoff\` section names a source or starts with "Unverified:".`;
  return [
    heading,
    `A workflow step found ${lines.length} line${lines.length === 1 ? '' : 's'} in the \`## Handoff\` section with no link, no issue or pull request number, no inline \`command\` or path, and no "Unverified:". Judge each one as "Evidence for facts" in your rules says:`,
    lines.map((l) => `- ${quiet(l.replace(/^\s*(?:[-*+]|\d+[.)])\s*/, ''))}`).join('\n'),
  ].join('\n\n');
}
