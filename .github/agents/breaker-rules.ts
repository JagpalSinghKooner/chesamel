// The circuit breaker (#1292, ADR-0020 decision 4): when agent runs keep
// failing one after another, stop starting tickets, check the system with the
// canaries, and either carry on by itself or hold for the Project Manager.
//
// - Trip: TRIP_RUNS (3) agent runs in a row, across every Role and `Agent
//   review`, each ending failed or adding `needs-human`, all within
//   TRIP_MINUTES (60). A run that ends well resets the count; a usage-limit or
//   API-limit wait and a `needs-info` stop neither count nor reset. Each run's
//   close-out says how it ended (breaker-outcome.ts) through one of its two
//   marker steps (BREAKER_STEPS), which breaker.ts reads from the run's jobs.
//   The Coordinator's `watch` (started by every failed Role run) and the
//   canaries (they have their own hold, #1290) have no marker: they never count.
//   Only runs that ended after the newest circuit breaker issue was opened
//   count, so one streak trips once.
// - On a trip (breaker.ts, workflow breaker.yml, as chesamel-bot): one `breaker`
//   issue (the kind #1290 opens: it holds the fill only), one #web-pm item
//   naming the three runs and main's newest system merge (#1290's list), each
//   stopped ticket labelled `restart-waiting` with RESTART_MARK, and kind
//   `canary` on main's head (the self-check). While the issue is open, each
//   later stopped ticket gets the same.
// - Self-check: both canaries pass after the trip: chesamel-bot takes
//   `restart-waiting` off those tickets (they stay `needs-human`), closes the
//   issue and says so in the item's thread. Either fails: the issue stays open
//   and the thread says so.
// - Resume: the Project Manager's own close of the issue (the forwarder's kind
//   `resume`), or "resume" in #web-pm, restarts every ticket waitsForBreaker()
//   finds, then fills (dispatch.ts resume()).
//
// Pure rules, no network. tests/site-agents-circuit-breaker.spec.ts runs them.

import { BOT, BREAKER, NEEDS_HUMAN, PROJECT_MANAGER, RESTART_WAITING, type Payload } from './engine.ts';
import { CANARY_ROLES } from './canary-request.ts';
import { canaryState, type CanaryCheckRun, type CanaryState, type MainCommit } from './canary-hold.ts';
import { pullOfSubject } from './security-events.ts';
import type { Outcome } from './breaker-outcome.ts';

/** How many failed runs in a row trip it. */
export const TRIP_RUNS = 3;
/** All within this many minutes, the first's end to the last's. */
export const TRIP_MINUTES = 60;

/**
 * The agent workflows whose runs count: every Role's and `Agent review`. A new
 * Role's workflow adds its file here, its name to breaker.yml's
 * `workflow_run`, and the marker steps to its close-out job (the spec checks).
 */
export const AGENT_WORKFLOWS = [
  'role-developer.yml',
  'role-content-writer.yml',
  'role-seo-specialist.yml',
  'role-harness-developer.yml',
  'role-designer.yml',
  'role-coordinator.yml',
  'review.yml',
] as const;

/** Each workflow's close-out job, which carries the marker steps. */
export const CLOSE_OUT_JOBS: Record<(typeof AGENT_WORKFLOWS)[number], string> = {
  'role-developer.yml': 'report',
  'role-content-writer.yml': 'report',
  'role-seo-specialist.yml': 'report',
  'role-harness-developer.yml': 'report',
  'role-designer.yml': 'apply',
  'role-coordinator.yml': 'apply',
  'review.yml': 'verdict',
};

/** The marker steps' names, exactly: breaker.ts finds a run's outcome by which of them ran. */
export const BREAKER_STEPS = {
  failed: 'Circuit breaker: count a failure (#1292)',
  ok: 'Circuit breaker: count a run that ended well (#1292)',
} as const;

/** A run that never counts, by its run name: the Coordinator's watch and any canary. Its jobs aren't read. */
export const uncounted = (title: string) => /^Coordinator: watch\b/.test(title) || /: canary\b/.test(title);

/** Only the fields of a run's jobs (`/actions/runs/{id}/jobs`) read here. */
export interface RunJob {
  steps?: { name: string; conclusion: string | null }[] | null;
}

/** How a run ended, from its marker steps: `none` when neither ran (it never counts). */
export function runOutcome(jobs: RunJob[]): Outcome {
  const ran = (name: string) => jobs.some((j) => (j.steps ?? []).some((s) => s.name === name && s.conclusion === 'success'));
  if (ran(BREAKER_STEPS.failed)) return 'failed';
  if (ran(BREAKER_STEPS.ok)) return 'ok';
  return 'none';
}

/** One finished agent run: its id, run name, link and when it ended. */
export interface AgentRun {
  id: number;
  title: string;
  url: string;
  ended: string;
}

export interface CountedRun extends AgentRun {
  outcome: Outcome;
}

/** A workflow run as the Actions API lists it (only these fields). */
export interface ApiRun {
  id: number;
  display_title: string;
  html_url: string;
  updated_at: string;
  status: string;
  conclusion: string | null;
}

/** The finished runs that may count, newest first: ended after `since` (the last trip), never a watch or a canary. */
export function candidates(runs: ApiRun[], since: string | null): AgentRun[] {
  const seen = new Set<number>();
  return runs
    .filter((r) => r.status === 'completed' && !uncounted(r.display_title) && (!since || Date.parse(r.updated_at) > Date.parse(since)))
    .filter((r) => !seen.has(r.id) && !!seen.add(r.id))
    .map((r) => ({ id: r.id, title: r.display_title, url: r.html_url, ended: r.updated_at }))
    .sort((a, b) => Date.parse(b.ended) - Date.parse(a.ended) || b.id - a.id);
}

const minutesBetween = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 60_000;

/**
 * Whether breaker.ts must read one more run's outcome, walking newest first:
 * not once a run ended well (the count is reset), TRIP_RUNS failed, or the
 * next run ended more than TRIP_MINUTES before the newest failure.
 */
export function readMore(read: CountedRun[], next: AgentRun | undefined): boolean {
  if (!next) return false;
  if (read.some((r) => r.outcome === 'ok')) return false;
  const failed = read.filter((r) => r.outcome === 'failed');
  if (failed.length >= TRIP_RUNS) return false;
  return !failed.length || minutesBetween(failed[0].ended, next.ended) <= TRIP_MINUTES;
}

/**
 * The three runs that trip it, newest first, or null: walking newest first and
 * skipping runs that neither count nor reset, the first TRIP_RUNS runs failed,
 * no run ended well among them, and the oldest ended within TRIP_MINUTES of the newest.
 */
export function tripOf(runs: CountedRun[]): CountedRun[] | null {
  const streak: CountedRun[] = [];
  for (const r of [...runs].sort((a, b) => Date.parse(b.ended) - Date.parse(a.ended) || b.id - a.id)) {
    if (r.outcome === 'none') continue;
    if (r.outcome === 'ok') break;
    streak.push(r);
    if (streak.length === TRIP_RUNS) break;
  }
  if (streak.length < TRIP_RUNS) return null;
  return minutesBetween(streak[0].ended, streak[TRIP_RUNS - 1].ended) <= TRIP_MINUTES ? streak : null;
}

/** The ticket or pull request a run worked, from its run name (`Developer: build #12`, `Agent review: #34 swept`), or null. */
export const subjectOf = (title: string): number | null => {
  const m = title.match(/#(\d+)\b/);
  return m ? Number(m[1]) : null;
};

/** The first line of a circuit breaker issue's body, so it is told apart from a canary's (#1290's breakerMark()). */
export const CIRCUIT_MARK = '<!-- circuit-breaker -->';

/** Whether an issue is a circuit breaker issue: chesamel-bot's, its body's first line CIRCUIT_MARK. */
export const isCircuitBreaker = (i: { user?: { login: string } | null; body?: string | null }) => i.user?.login === BOT && (i.body ?? '').replace(/\r\n/g, '\n').split('\n')[0] === CIRCUIT_MARK;

/** When the newest circuit breaker issue was opened (open or closed), or null: runs that ended before it never count again. */
export function lastTrip(issues: { user?: { login: string } | null; body?: string | null; created_at?: string; pull_request?: unknown }[]): string | null {
  return (
    issues
      .filter((i) => !i.pull_request && isCircuitBreaker(i) && i.created_at)
      .map((i) => i.created_at!)
      .sort()
      .at(-1) ?? null
  );
}

/** The open circuit breaker issue's number (the oldest, if somehow two), or null. */
export function openCircuitBreaker(issues: { number: number; state?: string; user?: { login: string } | null; body?: string | null; labels: { name: string }[]; pull_request?: unknown }[]): number | null {
  const open = issues.filter((i) => !i.pull_request && (i.state ?? 'open') === 'open' && i.labels.some((l) => l.name === BREAKER) && isCircuitBreaker(i)).map((i) => i.number);
  return open.length ? Math.min(...open) : null;
}

const short = (sha: string) => sha.slice(0, 7);
const when = (iso: string) => `${iso.slice(11, 16)} UTC`;

function mergeLine(merge: MainCommit | null, repo: string, md: boolean): string {
  if (!merge) return 'none found';
  const pull = pullOfSubject(merge.subject);
  const commit = `https://github.com/${repo}/commit/${merge.sha}`;
  if (md) return pull ? `#${pull} ([${short(merge.sha)}](${commit}), ${when(merge.at)})` : `[${short(merge.sha)}](${commit}) (${when(merge.at)})`;
  const c = `<${commit}|${short(merge.sha)}>`;
  return pull ? `<https://github.com/${repo}/pull/${pull}|#${pull}> (${c})` : c;
}

/** The circuit breaker issue, as chesamel-bot: labelled `breaker` (it holds the fill) and `needs-human`. */
export function breakerIssue(o: { runs: AgentRun[]; merge: MainCommit | null; repo: string; run: string }): { title: string; body: string; labels: string[] } {
  return {
    title: `Circuit breaker: ${o.runs.length} agent runs failed in a row, no new ticket starts`,
    body: [
      CIRCUIT_MARK,
      `@${PROJECT_MANAGER}, ${o.runs.length} agent runs in a row failed or stopped with \`${NEEDS_HUMAN}\` within ${TRIP_MINUTES} minutes, so the circuit breaker holds the queue (#1292, ADR-0020):`,
      '',
      ...o.runs.map((r) => `- [${r.title}](${r.url}), ended ${when(r.ended)}`),
      '',
      `Main's newest change to how agents run: ${mergeLine(o.merge, o.repo, true)}.`,
      '',
      `While this issue is open, no new ticket starts. Fix rounds, rebases, Coordinator runs and merges carry on. Each ticket these runs stopped, and each one stopped while this is open, is labelled \`${RESTART_WAITING}\`.`,
      '',
      'The Developer and Reviewer canaries run now on main as a self-check:',
      `- Both pass: the failures were the tickets' own. This issue closes by itself and the queue carries on; those tickets stay stopped (\`${NEEDS_HUMAN}\`) for you.`,
      '- Either fails: this stays open. Close it, or say "resume" in #web-pm, once it is dealt with: every `restart-waiting` ticket then restarts by itself. No ticket starts either until both canaries pass on main (#1290): run them again by hand on main, or the next change to how agents run does.',
      '',
      `[The breaker's run](${o.run})`,
    ].join('\n'),
    labels: [BREAKER, NEEDS_HUMAN],
  };
}

/** The one #web-pm item for a trip, naming the three runs and the last system merge. */
export function breakerText(o: { issue: number; runs: AgentRun[]; merge: MainCommit | null; repo: string }): string {
  return [
    `Circuit breaker: ${o.runs.length} agent runs in a row failed within ${TRIP_MINUTES} minutes, so no new ticket starts.`,
    ...o.runs.map((r) => `• <${r.url}|${r.title}>, ended ${when(r.ended)}`),
    `Main's newest change to how agents run: ${mergeLine(o.merge, o.repo, false)}.`,
    `<https://github.com/${o.repo}/issues/${o.issue}|#${o.issue}> holds the queue. The canaries run now as a self-check; I'll say here how it went. Say "resume" to restart the stopped tickets.`,
  ].join('\n');
}

/** The hidden line on a ticket the breaker stopped, so a resume finds it (waitsForBreaker()). */
export const restartMark = (issue: number) => `<!-- circuit-breaker: restart-waiting #${issue} -->`;
const RESTART_MARK_START = '<!-- circuit-breaker: restart-waiting #';

/** chesamel-bot's comment on each ticket a counted run stopped. */
export const restartComment = (issue: number) =>
  `${restartMark(issue)}\nThe circuit breaker #${issue} holds the queue, and this ticket's run was one of the failures, so it waits (labelled \`${RESTART_WAITING}\`). It restarts by itself when the Project Manager closes #${issue} or says "resume" in #web-pm (#1292). If the self-check passes, the failure was this ticket's own: it stays \`${NEEDS_HUMAN}\` and \`${RESTART_WAITING}\` comes off.`;

/**
 * Whether a stopped ticket waits for the circuit breaker's resume: it carries
 * `restart-waiting`, and chesamel-bot's newest comment on it is the breaker's
 * restart comment, so no later stop asked something new. Comments oldest first.
 */
export function waitsForBreaker(labels: string[], comments: { user: { login: string } | null; created_at: string; body: string | null }[]): boolean {
  if (!labels.includes(RESTART_WAITING)) return false;
  const newest = comments.filter((c) => c.user?.login === BOT).sort((a, b) => a.created_at.localeCompare(b.created_at)).at(-1);
  return !!newest && (newest.body ?? '').startsWith(RESTART_MARK_START);
}

/** The breaker issue a ticket's restart comment names, or null. */
export const breakerOfComment = (body: string | null | undefined): number | null => {
  const m = (body ?? '').match(/^<!-- circuit-breaker: restart-waiting #(\d+) -->/);
  return m ? Number(m[1]) : null;
};

/** Whether the breaker should label this ticket: open, stopped (`needs-human`), and not waiting already. */
export const labelsToWait = (t: { state: string; labels: string[] }) => t.state === 'open' && t.labels.includes(NEEDS_HUMAN) && !t.labels.includes(RESTART_WAITING);

/** How a self-check's kind `canary` message starts: dispatcher.yml's canary-watch skips it, so a failed self-check never opens a second breaker. */
export const SELF_CHECK_MESSAGE = 'Circuit breaker';

/** The self-check: kind `canary` on main's head, as chesamel-bot, the Developer and the Reviewer. */
export function selfCheckPayload(issue: number, sha: string): Payload {
  return { kind: 'canary', ticket: null, actor: BOT, message: `${SELF_CHECK_MESSAGE} #${issue}: the canaries check the system (#1292)`, canary: { sha, workflows: [...CANARY_ROLES] } };
}

/**
 * Where the self-check stands: the canaries on main's head at the trip
 * (`head`, its `at` the trip's time) and the commits after it, counting only
 * checks finished after the trip, so an earlier pass on the same commit never
 * counts. Pending until both report; no result 30 minutes after the trip is a
 * failure (canaryState()).
 */
export function selfCheckState(o: { head: MainCommit; checks: CanaryCheckRun[]; now: Date }): CanaryState {
  const after = o.checks.filter((c) => !!c.completed_at && Date.parse(c.completed_at) >= Date.parse(o.head.at));
  return canaryState({ merge: o.head, checks: after, now: o.now });
}

export type SelfCheckStep = { do: 'wait' } | { do: 'pass' } | { do: 'fail' } | { do: 'stop'; why: string };

/** One look: the issue closed meanwhile (the Project Manager's resume) stops it. */
export function selfCheckStep(state: CanaryState, issueOpen: boolean): SelfCheckStep {
  if (!issueOpen) return { do: 'stop', why: 'the breaker issue was closed meanwhile' };
  if (state.state === 'pending') return { do: 'wait' };
  if (state.state === 'passed') return { do: 'pass' };
  if (state.state === 'failed') return { do: 'fail' };
  return { do: 'stop', why: 'no self-check to follow' };
}

/** What the self-check says, on the issue (md) and in the #web-pm item's thread. */
export function selfCheckText(o: { issue: number; passed: boolean; state: CanaryState; tickets: number[]; md: boolean }): string {
  const list = o.tickets.map((n) => `#${n}`).join(', ');
  if (o.passed)
    return `The self-check passed: \`Canary (developer)\` and \`Canary (reviewer)\` both passed, so the failures were the tickets' own. ${o.md ? 'This issue closes' : `#${o.issue} is closed`} and the queue carries on.${o.tickets.length ? ` ${list} stay stopped (\`${NEEDS_HUMAN}\`) for you; \`${RESTART_WAITING}\` is off them.` : ''}`;
  const failed = o.state.state === 'failed' ? o.state.failed : [];
  const lines = failed.map((f) => {
    const what = f.why === 'timeout' ? 'no result in 30 minutes' : 'failed';
    const link = f.url ? (o.md ? ` ([run](${f.url}))` : ` (<${f.url}|run>)`) : '';
    return `\`Canary (${f.role})\`: ${what}${link}`;
  });
  return `The self-check failed: ${lines.join('; ') || 'a canary failed'}. ${o.md ? 'This issue stays' : `#${o.issue} stays`} open and no new ticket starts. Close it, or say "resume"${o.md ? ' in #web-pm' : ''}, once it is dealt with: every \`${RESTART_WAITING}\` ticket then restarts by itself.`;
}
