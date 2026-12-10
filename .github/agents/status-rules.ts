// The pinned status issue's body (#77, ADR-0009 decisions 2 and 10), as pure
// functions with no network, so tests/site-agents-status.spec.ts can run them
// on fixtures. status.ts gathers GitHub's data and calls them from
// .github/workflows/status.yml. A plain script, no model call.
//
// The sections, in order (Q1): last updated, Needs you, In flight, Next up,
// Blocked, Parked (#636), Merged recently, Harness. Each line links its ticket or pull
// request with `#<n>`.
//
// Q116: nothing in the body depends on the clock except the Harness window
// (24 hours) and Consolidation's age warning, so a re-run with nothing new
// leaves it unchanged and status.ts makes no edit. "Last updated" is when the
// body last changed.
//
// #433: the API line ("API: n of 5,000 left, resets hh:mm UTC") sits beside
// "Last updated", above the compared sections, so a new count alone never
// edits the issue (decided with the Project Manager, 5 Dec 2026). Crossing
// 500 left, either way, does: the warning always shows.
//
// #465: the status job writes with chesamel-ops (.github/agents/apps.ts), so
// the line shows both Apps, one line each, and warns under 500 for either.
// Until chesamel-ops exists its line says so, and its jobs spend chesamel-bot's.
//
// #794: beside it, the median push-to-merge time of the last 20 merged agent
// pull requests, also above the compared sections, so a new median alone
// never edits the issue; any other change writes the current one.

//
// #636 (ADR-0013, Q18): the Project Manager's one dashboard. Needs you is
// sorted by priority (high, then medium or none, then low), then oldest
// first; a Parked section lists the open `parked` issues by priority and
// number; In flight is split into the Site lane (3 slots) and the Harness lane
// (3 slots, #1250), counted as the dispatcher counts them (`laneOf()`).

import { AWAITING_PM, BOT, IN_PROGRESS, LANES, PRIORITIES, PRODUCTION_RED, PROJECT_MANAGER, READY, frontierOrder, laneOf, notFrontier, priorityOf, roleOf, roleTitle, type Lane, type Ticket } from './engine.ts';
import { APPROVAL_ONLY_MARKER, MAX_ROUNDS, quiet } from './review-rules.ts';
import { productionSection } from './production-rules.ts';
// #433: the same words as every App-token job's run summary.
import { apiText, low } from '../actions/api-budget/budget.mjs';
import { BOT_LOGIN, BOT_SLUG, OPS_LOGIN, OPS_SLUG } from './apps.ts';
// #957: the Preview's marker and the Project Manager's Approve record.
import { PR_MARK } from './slack-approval.ts';
import { pmApprovedBy } from './slack-approved.ts';

/**
 * #430: a `Policy check` summary carries this beside `APPROVAL_ONLY_MARKER`
 * when every wait is one a green `Agent review` clears. A copy of
 * `AWAITS_REVIEW_MARKER` in `.github/policy/policy.ts` (a gate this file
 * doesn't import); tests/site-agents-status-awaits-review.spec.ts keeps them equal.
 */
export const AWAITS_REVIEW_MARKER = '<!-- policy-check: awaits-review -->';
/**
 * #950: a `Policy check` summary carries this beside `APPROVAL_ONLY_MARKER`
 * when the pull request waits for its Requester's Approve in Slack and nothing
 * waits for the Project Manager. A copy of `AWAITS_SLACK_MARKER` in
 * `.github/policy/policy.ts`; tests/site-agents-slack-approval.spec.ts keeps them equal.
 */
export const AWAITS_SLACK_MARKER = '<!-- policy-check: awaits-slack -->';

export const LABEL = 'status';
export const TITLE = 'Site Agent status';
/** Splits the "last updated" line from the rest, which is what's compared (Q116). */
export const MARKER = '<!-- status: sections -->';
export const NEXT_UP = 5;
export const MERGED = 10;
export const FAILED_WINDOW_HOURS = 24;
/** Consolidation checks daily and runs weekly (#26 Q98): older than this, the schedule may have stopped. */
export const CONSOLIDATION_WARN_DAYS = 8;

/** The five checks a pull request needs, with the short names the body shows. */
export const CHECKS = [
  ['Build and test', 'Build'],
  ['URL parity on Preview', 'URL parity'],
  ['Cloudflare Pages', 'Cloudflare'],
  ['Policy check', 'Policy'],
  ['Agent review', 'Review'],
] as const;
export type CheckName = (typeof CHECKS)[number][0];

/**
 * The Site Agent workflows whose failures the Harness line shows (Q117):
 * not CI, `Policy` or Cloudflare, which show per pull request under In flight.
 */
export const isAgentWorkflow = (path: string) => {
  const file = path.split('/').pop() ?? '';
  return file.startsWith('role-') || ['forwarder.yml', 'dispatcher.yml', 'review.yml', 'diary.yml', 'diary-relay.yml', 'consolidation.yml', 'status.yml', 'production-check.yml', 'production-hold.yml'].includes(file);
};

// ---------------------------------------------------------------- input

export interface Ref {
  number: number;
  title: string;
}

export interface Waiting extends Ref {
  /**
   * `needs-info` or `needs-human` on a ticket or pull request, `approval` for a
   * risky-path pull request, or `code-owner` for one GitHub holds for a
   * code-owner review the `Policy check` doesn't ask for (#642), or `circle`
   * for the ticket the Coordinator's watch merged a possible circle into (#637).
   */
  why: 'needs-info' | 'needs-human' | 'circle' | 'approval' | 'code-owner' | 'slack-approve' | 'awaiting-pm';
  /** #957: for `slack-approve`, the Slack request whose thread holds the Preview and its Approve button. */
  request?: number;
  /** #1225: for `awaiting-pm`, the ticket's open pull request, when it was found. */
  pull?: number;
  pr: boolean;
  /** When the label was added, or when `Policy check` asked for the approval (ISO). */
  since: string;
  /** The issue's or pull request's labels, for its priority (#636). Left out, it counts as medium. */
  labels?: string[];
}

/** An open `parked` issue (#636). */
export interface ParkedTicket extends Ref {
  labels: string[];
}

/** A check run as GitHub's check-runs API gives it (only the fields read here). */
export interface CheckRun {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
  output?: { summary?: string | null } | null;
}

export interface Flight extends Ref {
  pr: { number: number; checks: CheckRun[]; rounds: number } | null;
  /** The ticket's labels, for its lane (#636). Left out, it counts in the Site lane. */
  labels?: string[];
}

export interface ReadyTicket extends Ticket, Ref {}

export interface Merged extends Ref {
  mergedAt: string;
}

export interface Run {
  name: string;
  url: string;
  at: string;
}

/** chesamel-bot's core allowance from `GET /rate_limit` (#433); `reset` in epoch seconds. */
export interface Budget {
  limit: number;
  remaining: number;
  reset: number;
}

/** chesamel-ops's allowance, or `missing` before the App exists (#465). */
export type OpsBudget = Budget | null | 'missing';

export interface StatusInput {
  /** Now (ISO): only the Harness window and Consolidation's age use it. */
  now: string;
  /**
   * chesamel-bot's API allowance (#433): null when the reading failed. status.ts
   * always sets it; left out, the line is too.
   */
  api?: Budget | null;
  /**
   * chesamel-ops's allowance (#465): null when the reading failed, `missing`
   * while the App doesn't exist yet (the status job's token is then
   * chesamel-bot's). Left out, the line shows chesamel-bot's alone, as #433 did.
   */
  opsApi?: OpsBudget;
  waiting: Waiting[];
  inFlight: Flight[];
  /** Every open `ready-for-agent` ticket, with its open blockers. */
  ready: ReadyTicket[];
  /** Every open `parked` issue (#636). status.ts always sets it; left out, the section is too. */
  parked?: ParkedTicket[];
  merged: Merged[];
  /** Site Agent runs that failed recently, any order (status.ts asks for the past 24 hours). */
  failedRuns: Run[];
  /** Consolidation's last run: the newest schedule or manual run whose `Apply` job succeeded (#26). */
  consolidation: Run | null;
  /**
   * Production's state (#175, Q115): the `production-red` issue that holds
   * (.github/policy/hold.ts), with `waitsFor` (main's head) when it is closed
   * but no check has passed there yet (#218), and the newest successful push
   * run of production-check.yml (the last good deploy). status.ts always sets
   * it; left out, the section is too.
   */
  production?: { redIssue: number | null; waitsFor?: string | null; lastGood: { sha: string; at: string } | null };
  /**
   * What the next run reuses instead of reading Actions runs again (#458),
   * written as a hidden line above the compared sections. status.ts always
   * sets it; left out, the line is too.
   */
  stored?: Stored;
  /**
   * #794: the median push-to-merge time of the last 20 merged agent pull
   * requests (pushToMerge), null when the read failed or found none. status.ts
   * always sets it; left out, the line is too.
   */
  speed?: Speed | null;
}

// ---------------------------------------------------------------- formatting

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** `2 Dec, 14:05 UTC`: an absolute time, so the body doesn't change as time passes (Q116). */
export function when(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}, ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
}

/** A title on one line, with no @mention or HTML comment, so the edit notifies no one (decision 10). */
export const title = (s: string) => quiet(s.replace(/\s+/g, ' ').trim());

const ref = (r: Ref) => `#${r.number} ${title(r.title)}`;

/** One check's state, from its newest run on the head commit. */
export function checkState(runs: CheckRun[], name: CheckName): string {
  const run = runs.filter((r) => r.name === name).sort((a, b) => b.id - a.id)[0];
  if (!run) return '·';
  if (run.status !== 'completed') return '⏳';
  if (run.conclusion === 'success') return '✅';
  if (run.conclusion === 'failure' && name === 'Policy check' && (run.output?.summary ?? '').includes(APPROVAL_ONLY_MARKER)) {
    // #442: a wait a green `Agent review` clears needs nothing from the
    // Project Manager, so it shows under In flight only, never Needs you.
    // #950: nor does a wait for the Requester's Approve in Slack.
    const s = run.output?.summary ?? '';
    return s.includes(AWAITS_SLACK_MARKER) ? '⏸ waiting for Slack' : s.includes(AWAITS_REVIEW_MARKER) ? '⏸ waiting for review' : '⏸ approval';
  }
  if (['neutral', 'skipped'].includes(run.conclusion ?? '')) return '➖';
  return '❌';
}

/**
 * Whether `Policy check` on a head only waits for the Project Manager's approval.
 * One that waits only for a green `Agent review` (`AWAITS_REVIEW_MARKER`, #430) doesn't (#442).
 */
export const awaitsApproval = (runs: CheckRun[]) => checkState(runs, 'Policy check') === '⏸ approval';

/**
 * #957: how a `Policy check` summary names the Project Manager's own Approve
 * press in Slack (#951's `slack-pm-approval` rule, `report()` in
 * `.github/policy/policy.ts`); tests/site-agents-status-slack-approve.spec.ts
 * keeps it in step.
 */
export const SLACK_PM_RULE = '**slack-pm-approval:**';

/**
 * #957: the Slack request whose Project Manager's Approve the newest `Policy
 * check` on a head waits for (an approval-only wait naming
 * `slack-pm-approval`), else null. Read from the check runs status.ts already
 * holds, so only a pull request it names costs a comments read.
 */
export function slackPmRequest(runs: CheckRun[]): number | null {
  const run = runs.filter((r) => r.name === 'Policy check').sort((a, b) => b.id - a.id)[0];
  const s = run?.output?.summary ?? '';
  if (run?.status !== 'completed' || run.conclusion !== 'failure' || !s.includes(APPROVAL_ONLY_MARKER) || !s.includes(SLACK_PM_RULE)) return null;
  return Number(s.slice(s.indexOf(SLACK_PM_RULE)).match(/Slack request #(\d+)/)?.[1]) || null;
}

/**
 * #957 (follow-up from #951; the Project Manager, 8 Dec 2026): whether a
 * pull request waits for the Project Manager's own Approve press in Slack on
 * head `sha`, so Needs you lists it. It does when the newest `Policy check`
 * on the head is an approval-only wait naming `slack-pm-approval` (alone, or
 * with the Requester's press or a risky path), its Preview of that head was
 * posted in the thread (chesamel-bot's `slack-preview` comment: before it
 * there is nothing to press), and no Project Manager's Approve record for that
 * head is there yet, so a press drops it at once, before the check runs again.
 * Returns the request (from the summary) and since when: the Preview's post.
 */
/** #957: a pull request comment as REST gives it (status.ts reads it through GraphQL). */
export interface PrComment {
  user: { login: string } | null;
  body: string | null;
  created_at: string;
}

export function slackPmWait(o: { runs: CheckRun[]; sha: string; comments: PrComment[] }): { request: number; since: string } | null {
  const request = slackPmRequest(o.runs);
  if (!request) return null;
  const preview = o.comments.find((c) => c.user?.login === BOT && (c.body ?? '').startsWith(PR_MARK.preview(o.sha)));
  if (!preview || pmApprovedBy(o.comments, o.sha)) return null;
  return { request, since: preview.created_at };
}

/**
 * #642 decision 2: whether GitHub holds an open pull request for a code-owner
 * review: its `reviewDecision` is `REVIEW_REQUIRED`, or a code-owner review
 * request is still pending and it isn't approved (#643's hiccup saw
 * `reviewDecision` empty on a pull request waiting for one). The Project
 * Manager's own pull requests and one already listed for its `Policy check`
 * approval are left out, so nothing is listed twice.
 */
export function codeOwnerWait(p: { reviewDecision: string | null; codeOwnerRequested: boolean; author: string; listed: boolean }): boolean {
  if (p.author === PROJECT_MANAGER || p.listed) return false;
  if (p.reviewDecision === 'REVIEW_REQUIRED') return true;
  return p.codeOwnerRequested && p.reviewDecision !== 'APPROVED';
}

// ---------------------------------------------------------------- sections

/** The priority label a ticket carries, the highest when it has two, or null for none (#636). */
export const priorityLabel = (labels: string[] = []): string | null => PRIORITIES.find((p) => labels.includes(p)) ?? null;

/** What a Needs you line asks of the Project Manager; any other `why` is shown as its label. */
const NEEDS_YOU_WHAT: Partial<Record<Waiting['why'], (w: Waiting) => string>> = {
  // #1046 (ADR-0018 decision 3): their list is approved with Approve on its #web-pm item, as slack-approve is.
  approval: () => 'your Approve in #web-pm (your list)',
  'code-owner': () => 'your code-owner review (GitHub)',
  // #957
  'slack-approve': (w) => `your Approve in Slack${w.request ? ` (request #${w.request}'s thread)` : ''}`,
  // #1225: the ticket gave its slot back while its pull request waits for them.
  'awaiting-pm': (w) => `its pull request ${w.pull ? `#${w.pull} ` : ''}waits for your Approve in #web-pm (\`awaiting-pm\`)`,
};

/** Needs you (#636): priority first (`priorityOf()`, no label counts as medium), then oldest first. */
export function needsYou(waiting: Waiting[]): string {
  const lines = [...waiting]
    .sort((a, b) => priorityOf(a.labels ?? []) - priorityOf(b.labels ?? []) || Date.parse(a.since) - Date.parse(b.since) || a.number - b.number)
    .map((w) => {
      const what = NEEDS_YOU_WHAT[w.why]?.(w) ?? `\`${w.why}\``;
      const priority = priorityLabel(w.labels);
      return `- ${ref(w)}${priority ? ` (${priority})` : ''}: ${what}, waiting since ${when(w.since)}`;
    });
  return section(`Needs you (${waiting.length})`, lines, 'Nothing is waiting on you.');
}

const LANE_TITLES: Record<Lane, string> = { site: 'Site lane', harness: 'Harness lane' };

/** In flight (#636): one list per lane, each with its own slots (`LANES`), counted as the dispatcher counts them (`laneOf()`). */
export function inFlight(flights: Flight[]): string {
  const line = (f: Flight) => {
    if (!f.pr) return `- ${ref(f)}: no pull request yet`;
    const checks = CHECKS.map(([name, short]) => `${short} ${checkState(f.pr!.checks, name)}`).join(' · ');
    const round = f.pr.rounds ? ` · fix round ${f.pr.rounds} of ${MAX_ROUNDS}` : '';
    return `- ${ref(f)}: pull request #${f.pr.number} · ${checks}${round}`;
  };
  const lanes = (Object.keys(LANES) as Lane[]).map((lane) => {
    const mine = flights.filter((f) => laneOf(f.labels ?? []) === lane).sort((a, b) => a.number - b.number);
    return `### ${LANE_TITLES[lane]} (${mine.length} of ${LANES[lane]})\n\n${mine.length ? mine.map(line).join('\n') : '_Nothing in flight._'}`;
  });
  const slots = Object.values(LANES).reduce((a, b) => a + b, 0);
  return `## In flight (${flights.length} of ${slots})\n\n${lanes.join('\n\n')}`;
}

/** Parked (#636): every open `parked` issue, by priority (no label counts as medium), then number. */
export function parked(tickets: ParkedTicket[]): string {
  const lines = [...tickets]
    .sort((a, b) => priorityOf(a.labels) - priorityOf(b.labels) || a.number - b.number)
    .map((t) => `- ${ref(t)} (${priorityLabel(t.labels) ?? 'no priority: counts as medium'})`);
  return section(`Parked (${tickets.length})`, lines, 'Nothing is parked.');
}

/** The frontier in the dispatcher's order (priority, then lowest number, #631), the Coordinator's tickets left out (#79 Q64). */
export function frontier(ready: ReadyTicket[]): ReadyTicket[] {
  return ready.filter((t) => notFrontier(t) === null && roleOf(t.labels) !== 'coordinator').sort(frontierOrder);
}

export function nextUp(ready: ReadyTicket[], n = NEXT_UP): string {
  const lines = frontier(ready)
    .slice(0, n)
    .map((t, i) => `${i + 1}. ${ref(t)} (${roleTitle(roleOf(t.labels)!)})`);
  return section('Next up', lines, 'No ticket can start now.');
}

export function blocked(ready: ReadyTicket[]): string {
  const lines = ready
    .filter((t) => t.open && t.labels.includes(READY) && !t.labels.includes(IN_PROGRESS) && !t.labels.includes(AWAITING_PM) && t.openBlockers.length)
    .sort((a, b) => a.number - b.number)
    .map((t) => `- ${ref(t)}: blocked by ${[...t.openBlockers].sort((a, b) => a - b).map((b) => `#${b}`).join(', ')}`);
  return section(`Blocked (${lines.length})`, lines, 'Nothing is blocked.');
}

export function merged(prs: Merged[], n = MERGED): string {
  const lines = [...prs]
    .sort((a, b) => Date.parse(b.mergedAt) - Date.parse(a.mergedAt))
    .slice(0, n)
    .map((p) => `- ${ref(p)}, merged ${when(p.mergedAt)}`);
  return section('Merged recently', lines, 'Nothing merged yet.');
}

export function harness(o: { now: string; failedRuns: Run[]; consolidation: Run | null }): string {
  const since = Date.parse(o.now) - FAILED_WINDOW_HOURS * 3600_000;
  const failed = o.failedRuns.filter((r) => Date.parse(r.at) >= since).sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0];
  const lines = [
    failed
      ? `- Last failed run in the past ${FAILED_WINDOW_HOURS} hours: [${title(failed.name)}](${failed.url}), ${when(failed.at)}`
      : `- No Site Agent run failed in the past ${FAILED_WINDOW_HOURS} hours.`,
  ];
  if (!o.consolidation) {
    lines.push('- Consolidation has never run. Run it from Actions, Consolidation, Run workflow.');
  } else {
    const days = (Date.parse(o.now) - Date.parse(o.consolidation.at)) / 86400_000;
    const warn =
      days > CONSOLIDATION_WARN_DAYS
        ? ` ⚠️ More than ${CONSOLIDATION_WARN_DAYS} days ago: its daily schedule may have stopped (GitHub stops it after 60 days without repo activity). Run it from Actions, Consolidation, Run workflow.`
        : '';
    lines.push(`- Consolidation last ran [${when(o.consolidation.at)}](${o.consolidation.url}).${warn}`);
  }
  return section('Harness', lines, '');
}

function section(heading: string, lines: string[], empty: string): string {
  return `## ${heading}\n\n${lines.length ? lines.join('\n') : `_${empty}_`}`;
}

// ---------------------------------------------------------------- the body

/** Everything below the "last updated" line: what a re-run compares (Q116). */
export function sections(input: StatusInput): string {
  return [
    needsYou(input.waiting),
    inFlight(input.inFlight),
    nextUp(input.ready),
    blocked(input.ready),
    // #636: left out only by a fixture; status.ts always reads it.
    ...(input.parked ? [parked(input.parked)] : []),
    merged(input.merged),
    harness(input),
    // #175 (Q115). An absolute time, like every other line here (Q116).
    ...(input.production
      ? [productionSection({ redIssue: input.production.redIssue, waitsFor: input.production.waitsFor, lastGoodSha: input.production.lastGood?.sha ?? null, lastGoodAt: input.production.lastGood ? when(input.production.lastGood.at) : null })]
      : []),
  ].join('\n\n');
}

export function body(sectionsText: string, updated: string, api?: Budget | null, opsApi?: OpsBudget, stored?: Stored, speed?: Speed | null): string {
  const line = api === undefined ? '' : `${apiLine(api, opsApi)}\n\n`;
  // #794: beside the API line, above the compared sections, so a new median alone never edits the issue.
  const fast = speed === undefined ? '' : `${speedLine(speed)}\n\n`;
  const kept = stored === undefined ? '' : `${storedLine(stored)}\n`;
  return `_Last updated ${when(updated)}. Kept current by \`status.yml\`; it never comments._\n\n${line}${fast}${kept}${MARKER}\n\n${sectionsText}\n`;
}

// ---------------------------------------------------------------- review speed (#794)

/** How many merged agent pull requests the median covers. */
export const SPEED_PRS = 20;

/** A merged `agent-pr` pull request: its last push (its head commit's date) and its merge. */
export interface SpeedPull {
  number: number;
  pushedAt: string;
  mergedAt: string;
}

/** The median push-to-merge minutes and how many pull requests it covers. */
export interface Speed {
  minutes: number;
  count: number;
}

/**
 * The median minutes from last push to merge of the newest `n` merged, by
 * merge time, rounded to a whole minute; null with none. A push dated after
 * the merge (a clock skew) counts as 0.
 */
export function pushToMerge(prs: SpeedPull[], n = SPEED_PRS): Speed | null {
  const newest = [...prs].sort((a, b) => Date.parse(b.mergedAt) - Date.parse(a.mergedAt)).slice(0, n);
  if (!newest.length) return null;
  const minutes = newest.map((p) => Math.max(0, (Date.parse(p.mergedAt) - Date.parse(p.pushedAt)) / 60_000)).sort((a, b) => a - b);
  const mid = Math.floor(minutes.length / 2);
  const median = minutes.length % 2 ? minutes[mid] : (minutes[mid - 1] + minutes[mid]) / 2;
  return { minutes: Math.round(median), count: newest.length };
}

/** The speed line (#794). */
export function speedLine(speed: Speed | null): string {
  if (!speed) return 'Push to merge: no merged agent pull request read.';
  return `Push to merge: median ${speed.minutes} min over the last ${speed.count} merged agent pull request${speed.count === 1 ? '' : 's'}.`;
}

/**
 * The API line (#433): a warning under 500 left. With chesamel-ops's
 * allowance too (#465), one line per App, each naming it.
 */
export function apiLine(api: Budget | null, opsApi?: OpsBudget): string {
  if (opsApi === undefined) return apiText(api);
  const ops = opsApi === 'missing' ? `not set up yet: its jobs spend ${BOT_SLUG}'s calls (#465).` : apiText(opsApi, OPS_SLUG);
  return `${BOT_SLUG}: ${apiText(api, BOT_SLUG)}  \n${OPS_SLUG}: ${ops}`;
}

/** Whether either App's allowance is low enough to warn about (#433, #465). */
export const warnsFor = (input: Pick<StatusInput, 'api' | 'opsApi'>): boolean =>
  [input.api, input.opsApi].some((b) => b != null && b !== 'missing' && low(b));

/** Whether a body status.ts wrote shows the API warning, above the compared sections. */
export function warnsApi(old: string | null | undefined): boolean {
  const text = old ?? '';
  const at = text.indexOf(MARKER);
  return (at < 0 ? '' : text.slice(0, at)).includes('⚠️ API:');
}

/** The sections of a body status.ts wrote before, or null for any other body. */
export function sectionsOf(old: string | null | undefined): string | null {
  const text = (old ?? '').replace(/\r\n/g, '\n');
  const at = text.indexOf(MARKER);
  return at < 0 ? null : text.slice(at + MARKER.length).trim();
}

/**
 * The status issue among open issues labelled `status`: the oldest written by
 * chesamel-bot or chesamel-ops (GraphQL names them `chesamel-bot`, REST
 * `chesamel-bot[bot]`). Anyone else's is ignored.
 */
export function pickIssue<T extends { number: number; author: string }>(issues: T[]): T | null {
  // #465: chesamel-ops writes it now, so an issue either App opened counts.
  const ours = issues.filter((i) => [BOT_LOGIN, OPS_LOGIN].some((login) => i.author === login || `${i.author}[bot]` === login));
  return ours.sort((a, b) => a.number - b.number)[0] ?? null;
}

/**
 * The new body, or null when nothing changed and the issue is left as it is
 * (Q116). The API count alone changes nothing; the warning starting or ending
 * does (#433).
 */
export function nextBody(old: string | null | undefined, input: StatusInput): string | null {
  const now = sections(input);
  const warning = input.api !== undefined && warnsApi(old) !== warnsFor(input);
  // #458: new stored values are kept even when the sections read the same, or
  // the next run would read them again.
  const kept = input.stored !== undefined && storedLineOf(old) !== storedLine(input.stored);
  return sectionsOf(old) === now.trim() && !warning && !kept ? null : body(now, input.now, input.api, input.opsApi, input.stored, input.speed);
}

// ---------------------------------------------------------------- reading less (#434)

/**
 * How long a run waits before it reads anything (#434 decision 1). The job's
 * `status-issue` concurrency runs one at a time and keeps only the newest
 * pending run, so events arriving during the wait collapse into one next run:
 * about 25 runs an hour at most, however busy the queue.
 */
export const WAIT_SECONDS = 120;

/** The event that started the run, as far as the wait needs it: `GITHUB_EVENT_NAME` and the payload. */
export interface Trigger {
  name: string | undefined;
  event?: {
    label?: { name?: string } | null;
    issue?: { labels?: { name: string }[] } | null;
    /** A finished Actions run (#458): its workflow file, name and the event that started it. */
    workflow_run?: { path?: string; name?: string; event?: string; id?: number; run_attempt?: number } | null;
  } | null;
}

/**
 * Whether the run waits WAIT_SECONDS before reading (#434). A manual run and
 * an event on a `production-red` issue (opened, closed, reopened, or the label
 * added or removed) update at once, so a rollback shows straight away
 * (decision 2). A local run with no event never waits.
 */
export function waitsBeforeReading(t: Trigger): boolean {
  if (!t.name || t.name === 'workflow_dispatch') return false;
  if (t.name !== 'issues') return true;
  const red = t.event?.label?.name === PRODUCTION_RED || (t.event?.issue?.labels ?? []).some((l) => l.name === PRODUCTION_RED);
  return !red;
}

/**
 * The "waiting since" times the old body already shows, by `#<n> <why>`
 * (#434 decision 3): status.ts keeps them instead of paging each waiting
 * ticket's events on every run. when() drops the year, so it's the latest
 * year that doesn't put the time after `now`; read back, when() gives the same
 * text, so a re-run still changes nothing (Q116).
 */
export function knownSince(old: string | null | undefined, now: string): Map<string, string> {
  const out = new Map<string, string>();
  const text = sectionsOf(old);
  if (!text) return out;
  const re = /^- #(\d+) .*: (?:`(needs-info|needs-human|circle)`|(your approval) \(risky path\)|(your Approve in #web-pm) \(your list\)|(your code-owner review) \(GitHub\)), waiting since (\d{1,2}) (\w{3}), (\d{2}):(\d{2}) UTC$/gm;
  const year = new Date(now).getUTCFullYear();
  for (const m of text.matchAll(re)) {
    const month = MONTHS.indexOf(m[7]);
    if (month < 0) continue;
    let at = Date.UTC(year, month, +m[6], +m[8], +m[9]);
    if (at > Date.parse(now)) at = Date.UTC(year - 1, month, +m[6], +m[8], +m[9]);
    out.set(sinceKey(+m[1], m[2] ?? (m[5] ? 'code-owner' : 'approval')), new Date(at).toISOString());
  }
  // #1225: an `awaiting-pm` ticket's line.
  const awaiting = /^- #(\d+) .*: its pull request (?:#\d+ )?waits for your Approve in #web-pm \(`awaiting-pm`\), waiting since (\d{1,2}) (\w{3}), (\d{2}):(\d{2}) UTC$/gm;
  for (const m of text.matchAll(awaiting)) {
    const month = MONTHS.indexOf(m[3]);
    if (month < 0) continue;
    let at = Date.UTC(year, month, +m[2], +m[4], +m[5]);
    if (at > Date.parse(now)) at = Date.UTC(year - 1, month, +m[2], +m[4], +m[5]);
    out.set(sinceKey(+m[1], AWAITING_PM), new Date(at).toISOString());
  }
  return out;
}

export const sinceKey = (n: number, why: string) => `#${n} ${why}`;

// ---------------------------------------------------------------- stored run lookups (#458)

/**
 * What a run keeps for the next one in a hidden line above the compared
 * sections (#458 decision 1), so it isn't read from Actions runs again:
 * production's last good deploy, Consolidation's last applied run, and, for
 * each production check run whose jobs were read, whether its page step
 * passed (#292). A run's `checked` never changes once read; a re-run of it
 * finishes as a Production check run, which reads everything afresh.
 */
export interface Stored {
  lastGood: { sha: string; at: string } | null;
  consolidation: { id: number; at: string } | null;
  checked: Record<string, boolean>;
  /**
   * #528: the finished Production check and Consolidation runs the stored
   * values already cover, as `<run id>.<attempt>` (runKey()). Left out by a
   * body from before #528, which then reads both once.
   */
  seen?: Seen;
}

/** #528: finished runs, by source, as `<run id>.<attempt>` keys. */
export interface Seen {
  production: string[];
  consolidation: string[];
}

const STORED_PREFIX = '<!-- status: stored ';
const STORED_SUFFIX = ' -->';

/** The hidden line: JSON in an HTML comment, `checked` in run order so the same values always write the same text. */
export function storedLine(s: Stored): string {
  const checked = Object.fromEntries(Object.entries(s.checked).sort(([a], [b]) => Number(a) - Number(b)));
  const seen = s.seen && { production: sortKeys(s.seen.production), consolidation: sortKeys(s.seen.consolidation) };
  return `${STORED_PREFIX}${JSON.stringify({ lastGood: s.lastGood, consolidation: s.consolidation, checked, ...(seen ? { seen } : {}) })}${STORED_SUFFIX}`;
}

/** The hidden line's text in a body status.ts wrote, or null. Only above the compared sections counts. */
export function storedLineOf(old: string | null | undefined): string | null {
  const text = (old ?? '').replace(/\r\n/g, '\n');
  const at = text.indexOf(MARKER);
  if (at < 0) return null;
  return text.slice(0, at).split('\n').find((l) => l.startsWith(STORED_PREFIX) && l.endsWith(STORED_SUFFIX)) ?? null;
}

const isAt = (v: unknown): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v));

/**
 * The values a body status.ts wrote keeps, or null when the line is missing
 * or doesn't read (a first run, or a body from before #458): then the run
 * reads them once as before.
 */
export function storedOf(old: string | null | undefined): Stored | null {
  const line = storedLineOf(old);
  if (!line) return null;
  let v: { lastGood?: unknown; consolidation?: unknown; checked?: unknown; seen?: unknown };
  try {
    v = JSON.parse(line.slice(STORED_PREFIX.length, -STORED_SUFFIX.length));
  } catch {
    return null;
  }
  if (!v || typeof v !== 'object' || !('lastGood' in v) || !('consolidation' in v)) return null;
  const good = v.lastGood as { sha?: unknown; at?: unknown } | null;
  const cons = v.consolidation as { id?: unknown; at?: unknown } | null;
  if (good !== null && (typeof good !== 'object' || typeof good.sha !== 'string' || !/^[0-9a-f]{7,40}$/.test(good.sha) || !isAt(good.at))) return null;
  if (cons !== null && (typeof cons !== 'object' || typeof cons.id !== 'number' || !isAt(cons.at))) return null;
  const checked: Record<string, boolean> = {};
  if (v.checked && typeof v.checked === 'object') {
    for (const [id, ok] of Object.entries(v.checked as Record<string, unknown>)) if (/^\d+$/.test(id) && typeof ok === 'boolean') checked[id] = ok;
  }
  // #528: a missing or broken `seen` is left out, so the run reads both once.
  const seen = v.seen as { production?: unknown; consolidation?: unknown } | null | undefined;
  const keys = (k: unknown): k is string[] => Array.isArray(k) && k.every((x) => typeof x === 'string' && RUN_KEY.test(x));
  return {
    lastGood: good && { sha: good.sha as string, at: good.at as string },
    consolidation: cons && { id: cons.id as number, at: cons.at as string },
    checked,
    ...(seen && typeof seen === 'object' && keys(seen.production) && keys(seen.consolidation) ? { seen: { production: seen.production, consolidation: seen.consolidation } } : {}),
  };
}

// ---------------------------------------------------------------- carrying a dropped run's refresh (#528)

const RUN_KEY = /^\d+\.\d+$/;
const sortKeys = (keys: string[]) => {
  const n = (k: string) => k.split('.').map(Number);
  return [...new Set(keys)].sort((a, b) => n(a)[0] - n(b)[0] || n(a)[1] - n(b)[1]);
};

/** A finished run's key: its id and attempt, so a re-run counts as new. */
export const runKey = (r: { id?: number; run_attempt?: number }) => (typeof r.id === 'number' ? `${r.id}.${r.run_attempt ?? 1}` : null);

/** How many of the newest finished runs status.ts lists per source and event (one call each, #528). */
export const SEEN_PER_PAGE = { production: 20, consolidation: 5 } as const;

/**
 * Which stored values this run reads again (#528, the Project Manager's
 * decision of 6 Dec 2026: "a status run that replaces a pending one carries
 * that run's Production check and Consolidation refresh forward").
 *
 * status.yml's `status-issue` concurrency keeps only the newest pending run,
 * and GitHub gives that run no handle on the one it dropped (a dropped run's
 * title is just "Status issue"). So instead of the trigger alone, a source is
 * read again whenever it has a finished run the stored values don't cover:
 * one in `latest` (the newest finished runs, listed before any refresh read)
 * missing from the stored `seen`, or the run that woke this one. A woken run
 * whose run an earlier status run already covered reads nothing again, so a
 * refresh is never done twice. Nothing stored, or no `seen` yet (a body from
 * before #528), reads both once.
 */
export function carryForward(o: { stored: Stored | null; trigger: Trigger; latest: Seen }): { refresh: { production: boolean; consolidation: boolean }; seen: Seen } {
  const woke = refreshes(o.trigger);
  const wokeKey = runKey(o.trigger.event?.workflow_run ?? {});
  const one = (k: keyof Seen) => {
    const known = new Set(o.stored?.seen?.[k] ?? []);
    const unknown = !o.stored?.seen;
    const fresh = o.latest[k].some((key) => !known.has(key));
    const byTrigger = woke[k] && (wokeKey === null || !known.has(wokeKey));
    return {
      refresh: unknown || fresh || byTrigger,
      // The newest page, plus the run that woke this one when the page doesn't show it yet.
      seen: sortKeys([...o.latest[k], ...(woke[k] && wokeKey ? [wokeKey] : [])]),
    };
  };
  const p = one('production');
  const c = one('consolidation');
  return { refresh: { production: !o.stored || p.refresh, consolidation: !o.stored || c.refresh }, seen: { production: p.seen, consolidation: c.seen } };
}

/** The workflow files whose finished runs make a status run read the stored values again. */
export const PRODUCTION_CHECK_FILE = 'production-check.yml';
export const CONSOLIDATION_FILE = 'consolidation.yml';

/**
 * Which stored values the run that `t` started reads again (#458 decision 1):
 * production's after a finished Production check run, Consolidation's after a
 * finished schedule or manual Consolidation run (the only ones findLastRun()
 * counts; a run an issue comment started can never be the last run). Every
 * other run reuses them and reads no Actions run's jobs.
 */
export function refreshes(t: Trigger): { production: boolean; consolidation: boolean } {
  const run = t.name === 'workflow_run' ? t.event?.workflow_run : null;
  if (!run) return { production: false, consolidation: false };
  const file = run.path?.split('/').pop()?.split('@')[0];
  const is = (f: string, name: string) => (file ? file === f : run.name === name);
  return {
    production: is(PRODUCTION_CHECK_FILE, 'Production check'),
    consolidation: is(CONSOLIDATION_FILE, 'Consolidation') && ['schedule', 'workflow_dispatch'].includes(run.event ?? ''),
  };
}

/** One ready ticket's `blockedBy` connection, as the blockers query returns it. */
export interface BlockerNode {
  number: number;
  blockedBy: { nodes: ({ number: number; state: string } | null)[]; pageInfo?: { hasNextPage: boolean } | null } | null;
}

/**
 * Each ticket's open blockers from the one GraphQL query (#458 decision 2).
 * A ticket whose blocker list ran past one page is left out, so status.ts
 * reads that one as before.
 */
export function blockersFrom(nodes: (BlockerNode | null)[]): Map<number, number[]> {
  const out = new Map<number, number[]>();
  for (const n of nodes) {
    if (!n?.blockedBy || n.blockedBy.pageInfo?.hasNextPage) continue;
    out.set(
      n.number,
      n.blockedBy.nodes.filter((b): b is { number: number; state: string } => !!b && b.state === 'OPEN').map((b) => b.number),
    );
  }
  return out;
}
