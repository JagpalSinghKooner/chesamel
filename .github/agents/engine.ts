// The Site Agent engine's rules (#17, ADR-0009), as pure functions with no
// network, so tests/site-agents-engine.spec.ts can run them on fixtures.
// The scripts beside this file call them from the workflows:
//
//   forward.ts     .github/workflows/forwarder.yml   triggers -> repository_dispatch
//   dispatch.ts    .github/workflows/dispatcher.yml  fills free slots from the frontier
//   after-merge.ts .github/workflows/dispatcher.yml  handoff, close, parent, request-done
//   context.ts     .github/workflows/role-developer.yml  the pre-filtered context file
//   tools.ts       .github/workflows/role-developer.yml  the allowed commands
//   report.ts      .github/workflows/role-developer.yml  caps, stops and freed slots
//   mark-rebase.ts .github/workflows/role-developer.yml  the neutral `Rebase` check
//
// role-content-writer.yml (#80), role-seo-specialist.yml (#82) and
// role-harness-developer.yml (#630) run the same four scripts with
// ROLE=content-writer, ROLE=seo-specialist and ROLE=harness-developer.
//
// The Reviewer's rules (#24) are in review-rules.ts, the Coordinator's (#79)
// in coordinator-rules.ts.

import { GREP_RULE } from './grep-rule.ts';
import { skillRules } from './skills.ts';
import { RECORDS_LOGIN } from './slack-approved.ts';
import { canaryRequestProblem, type CanaryRequest } from './canary-request.ts';
// #1248: the agents folder's byte-for-byte copy of .github/policy/slack-undo.ts,
// so a job that checks out .github/agents alone still loads engine.ts (#981).
import { trustedUndoOf } from './slack-undo-mark.ts';

export const PROJECT_MANAGER = 'JagpalSinghKooner';
export const BOT = 'chesamel-bot[bot]';
/** The only accounts whose labels, comments, merges and ticket bodies count (decision 5). */
export const TRUSTED = [PROJECT_MANAGER, BOT] as const;
/**
 * The App that pushes workflow files and turns on the Harness Developer's
 * auto-merge (#630, #653). It is not TRUSTED: only its merges are forwarded
 * (#807), since GitHub names it the sender of a merge its auto-merge made.
 */
export const MAINTAINER = 'chesamel-maintainer[bot]';
/**
 * The dispatcher's two lanes (#631, ADR-0013 Q7): the Site lane's 3 slots
 * (decision 9's 3) for every Role but the Harness Developer, and the Harness
 * lane's 3 slots for `role:harness-developer` (#1250; ADR-0013 had 1). Each
 * lane counts its own `in-progress` tickets.
 */
export const LANES = { site: 3, harness: 3 } as const;
export type Lane = keyof typeof LANES;
/** The frontier's order (#631, ADR-0013 Q13): high first; no priority label counts as medium. */
export const PRIORITIES = ['priority:high', 'priority:medium', 'priority:low'] as const;
/** repository_dispatch's event type: the one entry point (decision 12). */
export const EVENT_TYPE = 'site-agents';

export const READY = 'ready-for-agent';
export const IN_PROGRESS = 'in-progress';
export const NEEDS_INFO = 'needs-info';
export const NEEDS_HUMAN = 'needs-human';
export const AGENT_PR = 'agent-pr';
/** Marks a request the Project Manager wrote for the Coordinator (decision 27, #79). */
export const CHANGE_REQUEST = 'change-request';
/**
 * #920 (Q1 on #18): an issue the `slack` job opened for a new top-level Slack
 * message in a Request Channel. The one exception to "only the Project
 * Manager writes a request": the dispatcher starts the Coordinator's `intake`
 * on it only when SLACK_REQUEST_AUTHOR wrote it and its marker's Slack user is
 * in people.json (slack-intake.ts, coordinator-rules.ts coordinatorMode).
 */
export const SLACK_REQUEST = 'slack-request';
/**
 * #1247 (#1199 part 1, ADR-0019 decision 2): who opens a `slack-request`
 * issue, and so the only author any reader trusts for one: chesamel-records,
 * whose key only the `slack` job's `records` step reads (slack-records.ts
 * openRequest). Every Role posts as chesamel-bot, so a `slack-request` issue
 * chesamel-bot opened is anyone's and starts nothing.
 */
export const SLACK_REQUEST_AUTHOR = RECORDS_LOGIN;
/** A request of either kind: never closed or merged away by the watch. */
export const isRequest = (labels: string[]) => labels.includes(CHANGE_REQUEST) || labels.includes(SLACK_REQUEST);
/**
 * An open issue with this label means production failed its check and was
 * rolled back (#175, ADR-0010 decisions 6 and 7). While one is open the
 * dispatcher starts no frontier ticket. The `Policy check` reads the same
 * label (.github/policy/policy.ts) and the production check opens the issue
 * (production-rules.ts).
 */
export const PRODUCTION_RED = 'production-red';
/**
 * The pause switch (#632, #595, ADR-0013 decision 5): while an open issue
 * carries this label, the dispatcher starts no frontier ticket (so no
 * follow-up starts either), a restart by the Project Manager waits for resume,
 * and the Coordinator's `watch` restarts no stall. Fix rounds, rebases and
 * Coordinator runs on open work still finish, as under the production hold,
 * but nothing merges (#1165: the `Policy check` holds, .github/policy/pause.ts,
 * and pause.yml turns auto-merge off). Closing the issue, or taking the label
 * off, resumes (kind `resume`); pause.yml puts back anyone's but the Project
 * Manager's (pause-rules.ts).
 */
export const PAUSED = 'paused';
/**
 * The breaker (ADR-0020 decision 4): while an open issue carries this label,
 * the dispatcher's fill starts no frontier ticket. Unlike `paused` it holds
 * only the fill, never a merge, a restart or the `Policy check`. #1290 opens
 * one when a canary fails (canary-hold.ts); #1292's circuit breaker opens the
 * same kind. It closes on the Project Manager's own close or their "resume"
 * in #web-pm.
 */
export const BREAKER = 'breaker';
/** #1292: the forwarder's `resume` message for the Project Manager's own close of a `breaker` issue. */
export const breakerClosedMessage = (n: number) => `#${n} no longer holds the queue`;
/** On a restart that arrived while paused (the dispatcher's own comment), so `resume` runs it then (#632). */
export const PAUSED_RESTART_MARK = '<!-- dispatcher: restart-paused -->';
/**
 * On a ticket whose restart waits for resume (#632), added by the dispatcher
 * with its own token (so it starts no workflow). A restart made by taking
 * `needs-human` off leaves no stop label behind, so `resume` finds the
 * waiting ticket by this label as well as by its stop label.
 */
export const RESTART_WAITING = 'restart-waiting';
/**
 * A Parked item (#634, ADR-0013 decisions 7 and 8): a follow-up from a Harness
 * Developer pull request, or one three or more follow-ups deep. Never in the
 * frontier, even if it gets `ready-for-agent`, until promoted (#637).
 */
export const PARKED = 'parked';
/**
 * Stale tickets (#633, ADR-0013 decision 6): after each merge a plain script
 * (stale-mark.ts) labels every open ticket whose body names a file the merge
 * changed. Just before the dispatcher would start one, it starts the
 * Coordinator in mode `refresh` instead, which fixes the ticket's facts
 * against `main` once and takes the label off (stale-rules.ts).
 */
export const STALE = 'stale';
/**
 * #1225: a ticket whose open agent pull request waits only for the Project
 * Manager's approval (every other required check green, its `Policy check`
 * approval-only on their list, `waitsOnlyForPm()`). The fill takes
 * `in-progress` off and puts this on, so its slot starts the next frontier
 * ticket; it is never started again, its fix rounds and rebases take no slot,
 * and it comes off after the merge (after-merge.ts) or, once its pull request
 * is gone unmerged, at the next fill (plan()'s `unawait`).
 */
export const AWAITING_PM = 'awaiting-pm';
const STOPS = [NEEDS_INFO, NEEDS_HUMAN];

export const isTrusted = (login: string | undefined | null) => !!login && (TRUSTED as readonly string[]).includes(login);

/**
 * The first line of the Project Manager's #web-pm reply copied onto a ticket
 * (#865, slack-pm.ts pmReplyComment()). Since #1240 chesamel-records writes it
 * (slack-records.ts postRecord), so the dispatcher's `slack-pm-restart` can
 * check it was the Project Manager's press.
 */
export const PM_REPLY_MARK = '<!-- slack-pm-reply -->';

/** Whether `body` is the Project Manager's #web-pm reply: its first line is PM_REPLY_MARK. */
export const isPmReply = (body: string | null | undefined) => (body ?? '').replace(/\r\n/g, '\n').split('\n')[0] === PM_REPLY_MARK;

/**
 * Whether a comment counts as context (#1240): the Project Manager's or
 * chesamel-bot's (decision 5), or chesamel-records' copy of the Project
 * Manager's #web-pm reply, which stands for their own comment (ADR-0016
 * decision 14). Only for reading comments: no other chesamel-records comment
 * counts, and none starts, labels or restarts anything that `isTrusted` guards.
 */
export const isTrustedComment = (c: { user: { login: string } | null; body?: string | null }) =>
  isTrusted(c.user?.login) || (c.user?.login === RECORDS_LOGIN && isPmReply(c.body));

/**
 * Whether a ticket's body may be started, built and reviewed from: the
 * Project Manager or chesamel-bot wrote it, or (#1248) chesamel-records opened
 * it as an undo ticket, its first line the `slack-undo` marker
 * (trustedUndoOf()). The only other issue chesamel-records opens is a
 * `slack-request` (#1247, isTrustedBody()), which no Role builds from
 * (slack-records.ts openUndoTicket() and openRequest()), and its comments
 * stay untrusted.
 */
export const isTrustedTicket = (t: { author: string | undefined | null; body?: string | undefined | null }) => isTrusted(t.author) || !!trustedUndoOf(t);

/**
 * #1247: whether an issue's body counts: one the Project Manager or
 * chesamel-bot wrote, or a `slack-request` SLACK_REQUEST_AUTHOR opened. Only
 * for reading a body (a parent's, a request's); chesamel-records starts,
 * labels and comments nothing that `isTrusted` guards.
 */
export const isTrustedBody = (issue: { author: string | undefined | null; labels: string[] }) =>
  isTrusted(issue.author) || (issue.author === SLACK_REQUEST_AUTHOR && issue.labels.includes(SLACK_REQUEST));

/**
 * The one payload every trigger becomes (decision 12), documented in
 * docs/agents/handoff.md so a Slack relay can send the same thing.
 * - `ready`: a ticket was labelled `ready-for-agent`.
 * - `restart`: the Project Manager answered a `needs-info` or `needs-human` ticket.
 * - `merged`: a pull request merged; `ticket` is its ticket (or null), `message` its number.
 * - `manual`: someone ran the forwarder by hand, with or without a ticket.
 * - `freed`: a run stopped and gave its slot back, or (#1225) the verdict saw a green `Agent review` on an `in-progress` ticket's pull request.
 * - `request`: a `change-request` the Project Manager wrote was labelled (#79); the Coordinator splits it.
 * - `request-done`: a split parent closed with its last child (Q11); `ticket` is the parent.
 * - `fix`: `Agent review` sent the ticket's pull request back or found a red check (#24); `message` is the pull request's number.
 * - `rebase`: `Agent review` found the pull request only behind `main`'s redirects (#221); `message` is the pull request's number.
 * - `resume`: the `paused` issue closed or lost its label (#632), or (#1292) the Project Manager closed a `breaker`
 *   issue; restarts that waited run now, then the frontier fills.
 * - `slack-restart` (#921, Q2 on #18): the Requester answered in a Slack request's thread; only chesamel-bot sends it,
 *   from the dispatcher's `slack` job, and it runs that request's intake again, or (#936) restarts one of its Role
 *   tickets whose question for the Requester they answered, as the Project Manager's answer would.
 * - `slack-check` (#950, Q1 on #19): a Slack request's pull request got a green `Agent review`; only chesamel-bot
 *   sends it, from review.yml's verdict job. `ticket` is the pull request's ticket, `message` its number, and the
 *   Coordinator checks that one pull request (mode `pr-check`).
 * - `slack-pm-restart` (#865, ADR-0016 decision 14): the Project Manager answered a `needs-info` or `needs-human`
 *   ticket in its #web-pm thread; only chesamel-bot sends it, from the dispatcher's `slack` job, once it has
 *   checked the reply came from the member ID marked Project Manager in people.json, and the dispatcher restarts
 *   the ticket exactly as their own GitHub comment's `restart` would.
 * - `canary` (#1289, ADR-0020 decisions 1 and 3): run the canaries `canary.workflows` names, a short real agent run
 *   with no ticket that records `Canary (<role>)` on the commit it ran on; only chesamel-bot sends it, with
 *   `canary.sha`, the commit the merge left on main (canary-request.ts).
 */
export type Kind = 'ready' | 'restart' | 'merged' | 'manual' | 'freed' | 'request' | 'request-done' | 'fix' | 'rebase' | 'resume' | 'slack-restart' | 'slack-check' | 'slack-pm-restart' | 'canary';
export const KINDS: readonly Kind[] = ['ready', 'restart', 'merged', 'manual', 'freed', 'request', 'request-done', 'fix', 'rebase', 'resume', 'slack-restart', 'slack-check', 'slack-pm-restart', 'canary'];

export interface Payload {
  kind: Kind;
  ticket: number | null;
  actor: string;
  message: string;
  /** Kind `canary` only (#1289). */
  canary?: CanaryRequest;
}

// Only the fields of GitHub's webhook payloads the forwarder reads.
export interface GitHubEvent {
  action?: string;
  sender?: { login: string };
  label?: { name: string };
  issue?: { number: number; user?: { login: string }; labels?: { name: string }[]; pull_request?: unknown };
  comment?: { user?: { login: string }; html_url?: string };
  pull_request?: { number: number; merged?: boolean; body?: string | null; head?: { ref: string } };
  inputs?: { ticket?: string };
}

const labelNames = (issue: GitHubEvent['issue']) => (issue?.labels ?? []).map((l) => l.name);

/** `Ticket: #<n>` in a pull request body, else the `<n>-slug` branch. */
export function ticketOf(body: string | null | undefined, branch?: string): number | null {
  const named = (body ?? '').match(/^Ticket:\s*#(\d+)\b/m);
  if (named) return Number(named[1]);
  const fromBranch = branch?.match(/^(\d+)-/);
  return fromBranch ? Number(fromBranch[1]) : null;
}

/**
 * #1029: the other tickets a pull request names on an `Also:` line (`Also: #965`,
 * `**Also:** #11, #12`, `Also tickets: #11`), read only in the part of the body
 * holding the `Ticket:` line (up to the headings around it), so an "Also:" in a
 * Follow-ups item or the handoff's prose is never read. Each once, in order,
 * never the `Ticket:` one. None without a `Ticket:` line.
 */
export function alsoTicketsOf(body: string | null | undefined): number[] {
  const lines = (body ?? '').replace(/\r\n/g, '\n').split('\n');
  const at = lines.findIndex((l) => /^Ticket:\s*#\d+\b/.test(l));
  if (at < 0) return [];
  const ticket = Number(lines[at].match(/#(\d+)/)![1]);
  let start = at;
  while (start > 0 && !/^#/.test(lines[start - 1])) start--;
  let end = at + 1;
  while (end < lines.length && !/^#/.test(lines[end])) end++;
  const out: number[] = [];
  for (const line of lines.slice(start, end)) {
    const m = line.match(/^\s*(?:\*\*)?also(?:\s+tickets?)?\s*:\s*(?:\*\*)?(.*)$/i);
    if (!m) continue;
    for (const [, n] of m[1].matchAll(/#(\d+)\b/g)) {
      const k = Number(n);
      if (k !== ticket && !out.includes(k)) out.push(k);
    }
  }
  return out;
}

/**
 * Turns one GitHub event into the payload, or null when it must not reach the
 * dispatcher. Anyone other than the Project Manager or chesamel-bot is ignored
 * (decision 5), but for a merge by chesamel-maintainer (#807), and only the
 * Project Manager restarts a ticket (decision 15).
 */
export function toPayload(eventName: string, event: GitHubEvent, actor?: string): Payload | null {
  const sender = event.sender?.login ?? actor ?? '';
  switch (eventName) {
    case 'issues': {
      const issue = event.issue;
      if (!issue || issue.pull_request) return null;
      if (event.action === 'labeled' && event.label?.name === READY && isTrusted(sender)) {
        return { kind: 'ready', ticket: issue.number, actor: sender, message: `#${issue.number} labelled ${READY}` };
      }
      // #79: a request starts only when the Project Manager wrote it. A
      // `change-request` on anyone else's issue, or chesamel-bot's, starts nothing.
      if (event.action === 'labeled' && event.label?.name === CHANGE_REQUEST && isTrusted(sender) && issue.user?.login === PROJECT_MANAGER) {
        return { kind: 'request', ticket: issue.number, actor: sender, message: `#${issue.number} labelled ${CHANGE_REQUEST}` };
      }
      // #24's restart: the Project Manager takes `needs-human` off.
      if (event.action === 'unlabeled' && event.label?.name === NEEDS_HUMAN && sender === PROJECT_MANAGER) {
        return { kind: 'restart', ticket: issue.number, actor: sender, message: `${NEEDS_HUMAN} removed from #${issue.number}` };
      }
      // #632: the pause switch is off again, closed or unlabelled. #1163: only the
      // Project Manager's own close or unlabel, which the dispatcher reads again
      // (dispatch-sender.ts); the #web-pm resume is sent by the slack job itself.
      const unpaused = (event.action === 'unlabeled' && event.label?.name === PAUSED) || (event.action === 'closed' && labelNames(issue).includes(PAUSED));
      if (unpaused && sender === PROJECT_MANAGER) return { kind: 'resume', ticket: null, actor: sender, message: `#${issue.number} no longer pauses the queue` };
      // #1292: the Project Manager's own close of a `breaker` issue resumes too: the
      // circuit breaker's stopped tickets restart, then the fill runs (dispatch-sender.ts reads the close again).
      if (event.action === 'closed' && labelNames(issue).includes(BREAKER) && sender === PROJECT_MANAGER) return { kind: 'resume', ticket: null, actor: sender, message: breakerClosedMessage(issue.number) };
      return null;
    }
    case 'issue_comment': {
      const issue = event.issue;
      const author = event.comment?.user?.login;
      if (event.action !== 'created' || !issue || issue.pull_request) return null;
      // A comment from chesamel-bot, which chats also post as, never restarts.
      if (sender !== PROJECT_MANAGER || author !== PROJECT_MANAGER) return null;
      if (!labelNames(issue).some((l) => STOPS.includes(l))) return null;
      return { kind: 'restart', ticket: issue.number, actor: sender, message: event.comment?.html_url ?? `comment on #${issue.number}` };
    }
    case 'pull_request_target':
    case 'pull_request': {
      const pr = event.pull_request;
      if (event.action !== 'closed' || !pr?.merged) return null;
      // #807: a merge by chesamel-maintainer's auto-merge counts, sent as
      // chesamel-bot's: GitHub records a merge only after its checks and
      // approvals pass, so who pressed it adds no trust question.
      if (sender === MAINTAINER) return { kind: 'merged', ticket: ticketOf(pr.body, pr.head?.ref), actor: BOT, message: String(pr.number) };
      if (!isTrusted(sender)) return null;
      return { kind: 'merged', ticket: ticketOf(pr.body, pr.head?.ref), actor: sender, message: String(pr.number) };
    }
    case 'workflow_dispatch': {
      if (!isTrusted(sender)) return null;
      const n = Number(event.inputs?.ticket);
      return { kind: 'manual', ticket: n > 0 ? n : null, actor: sender, message: 'run by hand' };
    }
    default:
      return null;
  }
}

/**
 * The payload's own shape. Its actor is only what the sender wrote: who may
 * send each kind is decided by GitHub's sender and, for `restart` and
 * `resume`, the Project Manager's own event read again (#1163,
 * dispatch-sender.ts). The actor checks below stay as a second, quiet filter.
 */
export function payloadProblem(p: Partial<Payload> | null | undefined): string | null {
  if (!p || typeof p !== 'object') return 'no payload';
  if (!KINDS.includes(p.kind as Kind)) return `unknown kind ${JSON.stringify(p.kind)}`;
  if (!isTrusted(p.actor)) return `actor ${JSON.stringify(p.actor)} is not the Project Manager or ${BOT}`;
  if (p.kind === 'restart' && p.actor !== PROJECT_MANAGER) return `only ${PROJECT_MANAGER} restarts a ticket`;
  if (p.kind === 'slack-restart' && p.actor !== BOT) return `only ${BOT} sends slack-restart (#921)`;
  if (p.kind === 'slack-check' && p.actor !== BOT) return `only ${BOT} sends slack-check (#950)`;
  if (p.kind === 'slack-pm-restart' && p.actor !== BOT) return `only ${BOT} sends slack-pm-restart (#865)`;
  if (p.kind === 'canary' && p.actor !== BOT) return `only ${BOT} sends canary (#1289)`;
  if (p.kind === 'canary') {
    const bad = canaryRequestProblem(p.canary);
    if (bad) return `${bad} (#1289)`;
  }
  if (p.ticket != null && !(Number.isInteger(p.ticket) && p.ticket > 0)) return `bad ticket ${JSON.stringify(p.ticket)}`;
  if ((p.kind === 'restart' || p.kind === 'request' || p.kind === 'request-done' || p.kind === 'fix' || p.kind === 'rebase' || p.kind === 'slack-restart' || p.kind === 'slack-check' || p.kind === 'slack-pm-restart') && !p.ticket) return `${p.kind} needs a ticket`;
  if (p.kind === 'slack-check' && !/^[1-9]\d*$/.test(p.message ?? '')) return `slack-check needs the pull request's number as its message (#950)`;
  return null;
}

export interface Ticket {
  number: number;
  open: boolean;
  author: string;
  /** #1248: its body, read only for an undo ticket chesamel-records opened (isTrustedTicket()). */
  body?: string | null;
  labels: string[];
  /** Open issues that block this one (GitHub's native dependencies). */
  openBlockers: number[];
  /**
   * #1225: its open agent pull request, read by the fill only for an
   * `in-progress` or `awaiting-pm` ticket of a Role that opens pull requests:
   * `awaits-pm` when it waits only for the Project Manager (`waitsOnlyForPm()`),
   * `open` otherwise, `none` when an `awaiting-pm` ticket has none open and
   * its agent pull request closed unmerged (`pullEnded()`; a merged one, or
   * none found, is left as `open`, so its after-merge closes it). Left out,
   * nothing changes.
   */
  pull?: 'awaits-pm' | 'open' | 'none';
}

export const roleOf = (labels: string[]): string | null => {
  const roles = labels.filter((l) => l.startsWith('role:'));
  return roles.length === 1 ? roles[0].slice('role:'.length) : null;
};

/** A Role's workflow file (Q10). */
export const roleWorkflow = (role: string) => `role-${role}.yml`;

/**
 * A Role's name in prose and run names: `content-writer` -> `Content Writer`,
 * `seo-specialist` -> `SEO Specialist`. It must match each workflow's
 * `run-name`, since fix-run de-duplication looks runs up by it (#82).
 */
const ACRONYMS: Record<string, string> = { seo: 'SEO' };
export const roleTitle = (role: string) =>
  role
    .split('-')
    .map((w) => ACRONYMS[w] ?? w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');

/**
 * The Roles that open pull requests (`agent-pr`), so their tickets get fix
 * rounds, restarts on an open pull request and rebases, each worked by the
 * ticket's own Role (#80 Q67).
 */
export const PR_ROLES = ['developer', 'content-writer', 'seo-specialist', 'harness-developer'] as const;

/** The ticket's Role when it is one that opens pull requests, else null. */
export const prRole = (labels: string[]): string | null => {
  const role = roleOf(labels);
  return role && (PR_ROLES as readonly string[]).includes(role) ? role : null;
};

/** A ticket's lane (#631): the Harness lane for `role:harness-developer`, else the Site lane. */
export const laneOf = (labels: string[]): Lane => (roleOf(labels) === 'harness-developer' ? 'harness' : 'site');

/**
 * A ticket's priority rank (#631): 0 for `priority:high`, 1 for
 * `priority:medium` or none, 2 for `priority:low`. With two priority labels the
 * higher counts.
 */
export function priorityOf(labels: string[]): number {
  const ranks = PRIORITIES.map((p, i) => (labels.includes(p) ? i : -1)).filter((i) => i >= 0);
  return ranks.length ? Math.min(...ranks) : PRIORITIES.indexOf('priority:medium');
}

/** The frontier's order (#631): priority first, then the lowest issue number. */
export const frontierOrder = (a: Ticket, b: Ticket) => priorityOf(a.labels) - priorityOf(b.labels) || a.number - b.number;

/** Why a ticket is not in the frontier, or null when it could start now. */
export function notFrontier(t: Ticket): string | null {
  if (!t.open) return 'closed';
  if (!t.labels.includes(READY)) return `not ${READY}`;
  if (t.labels.includes(IN_PROGRESS)) return 'already in flight';
  if (t.labels.includes(AWAITING_PM)) return `${AWAITING_PM} (#1225): its pull request waits only for the Project Manager`;
  const stop = t.labels.find((l) => STOPS.includes(l));
  if (stop) return `waiting on the Project Manager (${stop})`;
  if (t.labels.includes(PARKED)) return `${PARKED} (#634): promoted before it starts`;
  if (!roleOf(t.labels)) return 'not exactly one role: label';
  if (!isTrustedTicket(t)) return `body written by ${t.author}, not the Project Manager or ${BOT}`;
  if (t.openBlockers.length) return `blocked by ${t.openBlockers.map((n) => `#${n}`).join(', ')}`;
  return null;
}

export interface Plan {
  /** `refresh` (#633): the ticket is `stale`, so the Coordinator refreshes it first, holding its slot. */
  start: { ticket: number; role: string; refresh?: true }[];
  /** Frontier tickets whose Role has no workflow yet (Q10): left alone, no slot used. */
  skipped: { ticket: number; reason: string }[];
  inFlight: number[];
  /** Why nothing started at all: production is red (#175), the queue is paused (#632), or the canary hold or a breaker (#1290). */
  held?: string;
  /** #1225: `in-progress` tickets whose pull request waits only for the Project Manager: `in-progress` off, `awaiting-pm` on. */
  release?: number[];
  /** #1225: `awaiting-pm` tickets with no open pull request any more (closed unmerged): `awaiting-pm` off. */
  unawait?: number[];
}

/**
 * #1225: the tickets as they stand once the fill has moved each released
 * ticket from `in-progress` to `awaiting-pm` and taken `awaiting-pm` off each
 * whose pull request is gone. Copies; the input is unchanged.
 */
export function settleAwaitingPm(tickets: Ticket[]): { tickets: Ticket[]; release: number[]; unawait: number[] } {
  const release: number[] = [];
  const unawait: number[] = [];
  const out = tickets.map((t) => {
    if (t.open && t.labels.includes(IN_PROGRESS) && t.pull === 'awaits-pm') {
      release.push(t.number);
      return { ...t, labels: [...t.labels.filter((l) => l !== IN_PROGRESS && l !== AWAITING_PM), AWAITING_PM] };
    }
    if (t.open && t.labels.includes(AWAITING_PM) && t.pull === 'none') {
      unawait.push(t.number);
      return { ...t, labels: t.labels.filter((l) => l !== AWAITING_PM) };
    }
    return t;
  });
  return { tickets: out, release, unawait };
}

/** #1225: a closed pull request as GitHub's `/pulls?state=closed` gives it (only these fields). */
export interface ClosedPull {
  merged_at: string | null;
  body: string | null;
  head: { ref: string };
  labels: { name: string }[];
}

/**
 * #1225 decision 4: how ticket `n`'s agent pull request ended, from the closed
 * pull requests: `merged` when any of its agent pull requests merged (the
 * merge's after-merge job closes the ticket, so the fill leaves it), `unmerged`
 * when it has closed ones and none merged (`awaiting-pm` comes off), `unknown`
 * when none is found (the fill leaves it, never risking a rebuild of merged work).
 */
export function pullEnded(n: number, closed: ClosedPull[]): 'merged' | 'unmerged' | 'unknown' {
  const own = closed.filter((p) => p.labels.some((l) => l.name === AGENT_PR) && ticketOf(p.body, p.head.ref) === n);
  if (own.some((p) => p.merged_at)) return 'merged';
  return own.length ? 'unmerged' : 'unknown';
}

/**
 * #1225: the head checks `waitsOnlyForPm()` reads, as GitHub's check-runs
 * API gives them (only these fields).
 */
export interface HeadCheck {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
  app?: { slug: string } | null;
  output?: { summary?: string | null } | null;
}

/**
 * A copy of `APPROVAL_ONLY_MARKER` in `.github/policy/policy.ts`, a gate this
 * file doesn't import (scripts check out `.github/agents` alone);
 * tests/site-agents-awaiting-pm.spec.ts keeps them equal.
 */
export const POLICY_APPROVAL_ONLY_MARKER = '<!-- policy-check: approval-only -->';
/** How a `Policy check` summary names a wait on the Project Manager's list (`risky-path`, `report()` in policy.ts). */
const PM_LIST_RULE = '**risky-path:**';
/** The App that posts `Agent review` and the `Policy check` (review-rules.ts's BOT_APP). */
const CHECKS_APP = 'chesamel-bot';

/**
 * #1225 decision 1: whether a pull request's head waits only for the Project
 * Manager: the newest `Build and test`, `URL parity on Preview`,
 * `Cloudflare Pages` and `Agent review` (chesamel-bot's) runs are green, and
 * the newest finished `Policy check` (chesamel-bot's) failed approval-only
 * waiting on their list. The newest finished one, since the verdict's own
 * Policy re-run may still be going when the fill reads it.
 */
export function waitsOnlyForPm(runs: HeadCheck[]): boolean {
  const newest = (name: string, finished = false) =>
    runs.filter((r) => r.name === name && (!finished || r.status === 'completed')).sort((a, b) => b.id - a.id)[0];
  for (const name of ['Build and test', 'URL parity on Preview', 'Cloudflare Pages', 'Agent review']) {
    const r = newest(name);
    if (!r || r.status !== 'completed' || r.conclusion !== 'success') return false;
    if (name === 'Agent review' && r.app?.slug !== CHECKS_APP) return false;
  }
  const policy = newest('Policy check', true);
  if (!policy || policy.conclusion !== 'failure' || policy.app?.slug !== CHECKS_APP) return false;
  const summary = policy.output?.summary ?? '';
  return summary.includes(POLICY_APPROVAL_ONLY_MARKER) && summary.includes(PM_LIST_RULE);
}

/** #1225 decision 3: a fix round takes a slot (`in-progress`) unless its ticket is `awaiting-pm`. */
export const fixRoundTakesSlot = (labels: string[]) => !labels.includes(AWAITING_PM);

/**
 * #1225: after a green `Agent review` of an agent pull request whose ticket
 * holds a slot, the verdict wakes the fill (kind `freed`), which releases the
 * slot when the pull request now waits only for the Project Manager.
 */
export const wakesFillAfterReview = (o: { conclusion: string; agentPr: boolean; ticket: number | null; labels: string[] }) =>
  o.conclusion === 'success' && o.agentPr && !!o.ticket && o.labels.includes(IN_PROGRESS);

/**
 * Fills each lane's free slots from the frontier (#631): the Site lane up to
 * 3, the Harness lane up to 3 (#1250), each counting only its own `in-progress`
 * tickets, so a full lane never holds the other. The frontier goes
 * `priority:high`, then `priority:medium` or none, then `priority:low`, lowest
 * issue number first inside each (Q2, `frontierOrder`). `preferred` (a manual
 * run naming a ticket) goes first if it qualifies, in its own lane.
 * `paused` (#632): the open `paused` issue, which starts nothing.
 * `canaryHeld` (#1290): why the canary hold or an open `breaker` issue holds
 * the fill (canary-hold.ts canaryHold()), which starts nothing.
 * #1225: a ticket whose pull request waits only for the Project Manager is
 * released (`release`, its slot free for this fill) and an `awaiting-pm` one
 * whose pull request is gone rejoins the frontier (`unawait`), as
 * `settleAwaitingPm()` says.
 */
export function plan(
  given: Ticket[],
  workflows: Set<string>,
  preferred?: number | null,
  productionRed?: number | null,
  waitsFor?: string | null,
  paused?: number | null,
  canaryHeld?: string | null,
): Plan {
  const { tickets, release, unawait } = settleAwaitingPm(given);
  const flying = tickets.filter((t) => t.open && t.labels.includes(IN_PROGRESS));
  const inFlight = flying.map((t) => t.number);
  if (paused) return { start: [], skipped: [], inFlight, held: `paused by #${paused}, so no ticket starts until it is closed or loses its \`${PAUSED}\` label (#632)` };
  // #175, Q2: while production is red only frontier starts are held. Fix
  // rounds, rebases and Coordinator runs carry on, since the Policy check
  // already keeps their pull requests from merging. #218: a red issue closed
  // before production's check passed on main's head (`waitsFor`) still holds
  // (.github/policy/hold.ts decides it).
  if (productionRed && waitsFor)
    return {
      start: [],
      skipped: [],
      inFlight,
      held: `production-red #${productionRed} is closed, but no ticket starts until a production check passes on main's head (${waitsFor.slice(0, 7)}) (ADR-0010 decision 7)`,
    };
  if (productionRed) return { start: [], skipped: [], inFlight, held: `production is red (#${productionRed}), so no ticket starts until it is closed (ADR-0010 decision 7)` };
  // #1290 (ADR-0020 decisions 1 and 4): an open `breaker` issue, or main's newest
  // change to how agents run without two passing canaries (canaryHold() in
  // canary-hold.ts says why). Like the production hold, only frontier starts wait.
  if (canaryHeld) return { start: [], skipped: [], inFlight, held: canaryHeld };
  const frontier = orderFrontier(tickets.filter((t) => notFrontier(t) === null), preferred);
  const start: Plan['start'] = [];
  const skipped: Plan['skipped'] = [];
  const free = freeSlots(tickets);
  for (const t of frontier) {
    const role = roleOf(t.labels)!;
    const never = neverStarts(role, workflows);
    if (never) {
      skipped.push({ ticket: t.number, reason: never });
      continue;
    }
    const lane = laneOf(t.labels);
    if (free[lane] === 0) continue;
    start.push({ ticket: t.number, role, ...(t.labels.includes(STALE) ? { refresh: true as const } : {}) });
    free[lane]--;
  }
  return { start, skipped, inFlight, ...(release.length ? { release } : {}), ...(unawait.length ? { unawait } : {}) };
}

/** The frontier in plan()'s order: `frontierOrder`, then `preferred` (a manual run naming a ticket) first. Sorts a copy. */
export function orderFrontier<T extends Ticket>(frontier: T[], preferred?: number | null): T[] {
  const out = [...frontier].sort(frontierOrder);
  if (preferred) out.sort((a, b) => Number(b.number === preferred) - Number(a.number === preferred));
  return out;
}

/** Each lane's free slots (#631): its size less its open `in-progress` tickets. */
export function freeSlots(tickets: Ticket[]): Record<Lane, number> {
  const flying = tickets.filter((t) => t.open && t.labels.includes(IN_PROGRESS));
  const free: Record<Lane, number> = { site: 0, harness: 0 };
  for (const lane of Object.keys(LANES) as Lane[]) free[lane] = Math.max(0, LANES[lane] - flying.filter((t) => laneOf(t.labels) === lane).length);
  return free;
}

/** Why a frontier ticket of this Role is never started from the frontier, or null. */
export function neverStarts(role: string, workflows: Set<string>): string | null {
  // Q64 (#79): the Coordinator starts only from `request` or `request-done`, never the frontier.
  if (role === 'coordinator') return 'the Coordinator starts only from a change-request or a closed split parent (#79, Q64)';
  if (!workflows.has(roleWorkflow(role))) return `no ${roleWorkflow(role)} yet`;
  return null;
}

/**
 * Reads blockers only where they can change what plan() starts (#677): for
 * each frontier candidate (every test passed but blockers), in plan()'s
 * order, while its lane still has a free slot, skipping a Role plan() never
 * starts from the frontier. A blocked candidate leaves its slot free for the
 * next; once a lane is full no more of its candidates are read. A candidate
 * not read keeps `openBlockers: []`, which changes nothing: plan() reaches it
 * only with its lane full, or skips it for its Role. So plan() on the result
 * starts exactly the tickets it starts with every blocker read.
 */
export async function readNeededBlockers(
  tickets: Ticket[],
  workflows: Set<string>,
  preferred: number | null | undefined,
  blockersOf: (n: number) => Promise<number[]>,
): Promise<Ticket[]> {
  // #1225: judged as plan() sees them, released slots free and unawaited tickets candidates.
  const view = settleAwaitingPm(tickets).tickets;
  const byNumber = new Map(tickets.map((t) => [t.number, t]));
  const free = freeSlots(view);
  for (const v of orderFrontier(view.filter((x) => notFrontier({ ...x, openBlockers: [] }) === null), preferred)) {
    if (neverStarts(roleOf(v.labels)!, workflows)) continue;
    const lane = laneOf(v.labels);
    if (free[lane] === 0) continue;
    const t = byNumber.get(v.number)!;
    t.openBlockers = await blockersOf(t.number);
    if (!t.openBlockers.length) free[lane]--;
  }
  return tickets;
}

/** The oldest open issue labelled `paused` (#632), or null. Pull requests don't count. */
export function pausedBy(issues: { number: number; state?: string; labels: { name: string }[]; pull_request?: unknown }[]): number | null {
  const open = issues.filter((i) => !i.pull_request && (i.state ?? 'open') === 'open' && i.labels.some((l) => l.name === PAUSED)).map((i) => i.number);
  return open.length ? Math.min(...open) : null;
}

/** The comment the dispatcher posts on a restart that waits for resume (#632, the Project Manager on #595: "No, it waits for resume"). */
export const pausedRestartComment = (paused: number) =>
  `${PAUSED_RESTART_MARK}\nThe queue is paused by #${paused}, so this restart waits (labelled \`${RESTART_WAITING}\`). It runs by itself when #${paused} is closed or loses its \`${PAUSED}\` label (#632).`;

/**
 * Whether a stopped ticket's restart waited for resume (#632): the dispatcher's
 * newest paused-restart comment (posted with its own token, as
 * github-actions[bot]) is newer than chesamel-bot's newest comment, so no
 * later stop asked a new question since. Comments oldest first.
 */
export function restartsOnResume(comments: { user: { login: string } | null; created_at: string; body: string | null }[]): boolean {
  const at = (pred: (c: (typeof comments)[number]) => boolean) =>
    comments
      .filter(pred)
      .map((c) => c.created_at)
      .sort()
      .pop() ?? '';
  const waited = at((c) => c.user?.login === 'github-actions[bot]' && (c.body ?? '').includes(PAUSED_RESTART_MARK));
  return !!waited && waited > at((c) => c.user?.login === BOT);
}

/**
 * The `## Handoff` section at the end of a pull request body (Q6), without its
 * heading. An agent may also repeat handoff.md's own `## Handoff from #<n>: …`
 * heading under it (#114 did); that heading is dropped too, since
 * handoffComment adds it.
 */
export function extractHandoff(body: string | null | undefined): string | null {
  const text = (body ?? '').replace(/\r\n/g, '\n');
  const at = text.search(/^## Handoff\b/m);
  if (at < 0) return null;
  const lines = text.slice(at).split('\n');
  const kept: string[] = [];
  for (const [i, line] of lines.entries()) {
    const blank = kept.every((l) => !l.trim());
    // Skip the heading, and a repeat of it before any text; stop at any later heading.
    if (/^## Handoff\b/.test(line) && (i === 0 || blank)) continue;
    if (/^## /.test(line)) break;
    kept.push(line);
  }
  const rest = kept.join('\n').trim();
  return rest ? rest : null;
}

/** The comment posted on the ticket and each ticket it unblocks. */
export function handoffComment(ticket: number, title: string, prUrl: string, handoff: string): string {
  return `## Handoff from #${ticket}: ${title}\n\n_Copied from ${prUrl} when it merged._\n\n${handoff}`;
}

/**
 * Whether a child still holds its parent open: open and not `parked` (#948,
 * ADR-0016 decision 41: a parked follow-up never holds its parent).
 */
export const holdsParent = (c: { open: boolean; parked?: boolean }) => c.open && !c.parked;

/**
 * A split parent closes once every child is closed (decision 40), a `parked`
 * one aside (#948): at least one child closed, and every open one parked.
 */
export const parentDone = (children: { open: boolean; parked?: boolean }[]) => children.some((c) => !c.open) && !children.some(holdsParent);

/**
 * Which Q5 cap a Role run hit: `turns` when its execution file said
 * error_max_turns, `time` when the work job didn't succeed and ran to within a
 * minute of `timeout-minutes: 120` (a timed-out job may end as failure or cancelled).
 */
export function whichCap(cap: string, result: string, minutes: number, limit = 120): 'turns' | 'time' | null {
  if (cap === 'turns') return 'turns';
  if (result !== 'success' && minutes >= limit - 1) return 'time';
  return null;
}

/** The scripts in scripts/measure-live/ a Role that opens pull requests may run (#153). Each reads only chesamel.com, our local build or a Preview (args.mjs). */
export const MEASURE_SCRIPTS = ['measure.mjs', 'colours.mjs', 'shots.mjs', 'motion.mjs', 'text.mjs'] as const;

/**
 * The video compressor (#489). The Content Writer and SEO Specialist inherit
 * it, as every Developer command (Q65, Q85), and their workflows install ffmpeg
 * as copies of role-developer.yml (Q69); only the Developer's run rules use it.
 */
export const VIDEO_TOOL = 'Bash(node scripts/compress-video.mjs:*)';

/**
 * The picture shrinker (#1080, the Project Manager on 9 Dec): re-encodes a
 * raster embedded in an SVG under public/ at the size it is shown, with no
 * visible change, and prints the sizes and a side-by-side check. It takes the
 * SVG's path and `--width=<CSS px>` only; every builder Role shares it.
 */
export const SVG_IMAGE_TOOL = 'Bash(node scripts/shrink-svg-image.mjs:*)';

/**
 * Copies and logs inside the checkout only (#870, the Project Manager: "allow
 * file copies and saving build logs inside the checkout only, never outside
 * it"). `copy-in-checkout.mjs` copies several files, or a folder's files, into
 * one folder, refusing any path outside the checkout or through `.git`;
 * `keep-log.mjs` runs one command a Role may already run and keeps its whole
 * output under `.site-agent/logs/`. Neither adds a command a Role couldn't
 * already run, and `Bash(cp:*)` stays as it was.
 */
export const CHECKOUT_TOOLS = ['Bash(node scripts/copy-in-checkout.mjs:*)', 'Bash(node scripts/keep-log.mjs:*)'] as const;

/**
 * The one type check (#1040, the Project Manager: "one documented type-check
 * command that exits 0 on a clean main"): `astro sync`, then
 * `tsc --noEmit -p .`. Exact, with no arguments.
 */
export const TYPECHECK_TOOL = 'Bash(node scripts/typecheck.mjs)';

/**
 * The Developer's allowed and banned tools (#17 item 3), plus its own skills
 * (#969, ADR-0016 decision 31). A ban wins over an allow.
 */
export function developerTools(ticket: number) {
  const base = builderTools(ticket);
  return { allowed: [...base.allowed, ...skillRules('developer')], banned: base.banned };
}

/**
 * The commands every builder Role shares, with no skill: the Developer's list
 * before #969. Each Role adds its own skills to it (`skillRules()`); the
 * Content Writer has none (decision 31).
 */
function builderTools(ticket: number) {
  const allowed = [
    'Read',
    'Glob',
    'Grep',
    // #869: one plain grep with any quoted pattern; paths stay in the checkout.
    GREP_RULE,
    'Edit',
    'MultiEdit',
    'Write',
    'TodoWrite',
    // #1161 (ADR-0019 decision 4): installs run no package's scripts.
    'Bash(npm ci --ignore-scripts)',
    'Bash(npm run:*)',
    'Bash(npm test:*)',
    'Bash(npx playwright:*)',
    'Bash(npx astro:*)',
    // #153: one rule per script. `:*` needs a space after the prefix, so a
    // folder prefix never matched, and an allow rule never matches past
    // BASE=… in front: the scripts take --ours or --base= instead.
    ...MEASURE_SCRIPTS.map((s) => `Bash(node scripts/measure-live/${s}:*)`),
    'Bash(python3 scripts/measure-live/compare.py:*)',
    // #489: a live video over Cloudflare's 25 MB limit, re-encoded under it.
    // The script takes only a live upload URL; raw ffmpeg is never allowed.
    VIDEO_TOOL,
    // #1080: a picture embedded in an SVG, shrunk at the size it is shown.
    SVG_IMAGE_TOOL,
    // #870: copies and logs inside the checkout only.
    ...CHECKOUT_TOOLS,
    // #1040: the one type check.
    TYPECHECK_TOOL,
    'Bash(git:*)',
    'Bash(ls:*)',
    'Bash(mkdir:*)',
    'Bash(cp:*)',
    'Bash(mv:*)',
    'Bash(rm:*)',
    'Bash(sleep:*)',
  ];
  // #1161 (ADR-0019 decision 4): the model runs with a read-only token and
  // writes nothing on GitHub. It leaves its pull request, its stop and its
  // comment as files in `.site-agent/`, which the workflow's push job, with no
  // model in it, applies (builder-push-rules.ts).
  const banned = [
    'WebFetch',
    'WebSearch',
    'Bash(git push:*)',
    'Bash(gh pr create:*)',
    'Bash(gh pr edit:*)',
    'Bash(gh issue comment:*)',
    'Bash(gh issue edit:*)',
    'Bash(gh issue view:*)',
    'Bash(gh pr view:*)',
    'Bash(gh pr merge:*)',
    'Bash(gh api:*)',
    'Bash(gh search:*)',
    'Bash(gh run:*)',
    'Bash(gh workflow:*)',
    'Bash(curl:*)',
    'Bash(wget:*)',
    'Bash(ffmpeg:*)',
    'Bash(ffprobe:*)',
  ];
  return { allowed, banned };
}

/**
 * The Content Writer's tools (#80): the Developer's, plus reading live
 * chesamel.com (Q65: WebFetch on that domain only; any other web read is
 * refused, since nothing else is allowed) and copying an image from live's
 * uploads to the same path under public/ (Q66).
 */
export function contentWriterTools(ticket: number) {
  // #969: the Developer's commands without its skills (decision 31: none).
  const dev = builderTools(ticket);
  const allowed = [
    ...dev.allowed,
    'WebFetch(domain:chesamel.com)',
    'WebFetch(domain:www.chesamel.com)',
    'Bash(node scripts/copy-live-upload.mjs:*)',
  ];
  // WebFetch comes off the ban list, since a ban wins over any allow.
  const banned = dev.banned.filter((b) => b !== 'WebFetch');
  return { allowed, banned };
}

/**
 * The SEO Specialist's tools (#82 Q85): the Developer's, plus WebFetch on
 * live chesamel.com only, as the Content Writer's. Exact titles, descriptions,
 * share images and addresses come from `npm run seo:live` and
 * `npm run inventory`, which `npm run` already allows. No image copier: share
 * images are fetched by seo:live.
 */
export function seoSpecialistTools(ticket: number) {
  // #969: the Developer's commands, with its own skill (`research`) in place of the Developer's.
  const dev = builderTools(ticket);
  const allowed = [...dev.allowed, 'WebFetch(domain:chesamel.com)', 'WebFetch(domain:www.chesamel.com)', ...skillRules('seo-specialist')];
  const banned = dev.banned.filter((b) => b !== 'WebFetch');
  return { allowed, banned };
}

/**
 * The Harness Developer's tools (#630, ADR-0013 decision 1): the Developer's.
 * Like every builder Role since #1161, the model only commits on its
 * `<n>-<slug>` branch and leaves its writes in `.site-agent/`; its push job
 * pushes the branch with chesamel-maintainer's key (workflow files need it)
 * and opens the pull request with chesamel-bot's.
 */
export function harnessDeveloperTools(ticket: number) {
  // #969: the Developer's commands, with its own skills in place of the Developer's.
  const dev = builderTools(ticket);
  return { allowed: [...dev.allowed, ...skillRules('harness-developer')], banned: dev.banned };
}

/** The allowed and banned tools for a Role that opens pull requests. */
export function roleTools(role: string, ticket: number) {
  if (role === 'developer') return developerTools(ticket);
  if (role === 'harness-developer') return harnessDeveloperTools(ticket);
  if (role === 'content-writer') return contentWriterTools(ticket);
  if (role === 'seo-specialist') return seoSpecialistTools(ticket);
  throw new Error(`No tool list for the ${role} Role`);
}
