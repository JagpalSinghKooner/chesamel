// #1163 (ADR-0019 decision 6, finding H1 on #1134): the dispatcher believes
// GitHub, not the payload. A repository_dispatch's `client_payload.actor` is
// whatever its sender wrote, so it never decides who may cause a kind. GitHub's
// own `sender.login` does, and for the kinds only the Project Manager may
// cause, the dispatcher reads their own GitHub event again (the comment, or the
// label or close) rather than taking the payload's word for it.
//
// Pure rules, no network, so tests/site-agents-dispatch-sender.spec.ts runs
// them on fixtures; dispatch.ts makes the reads and calls them.

import { BOT, BREAKER, NEEDS_HUMAN, NEEDS_INFO, PAUSED, PROJECT_MANAGER, isPmReply, type Kind, type Payload } from './engine.ts';
import { RECORDS_LOGIN } from './slack-approved.ts';
import { resumeRecordProblem } from './slack-pm-close-pause.ts';

/** The login GitHub gives a workflow's own GITHUB_TOKEN: the forwarder's, verdict.ts's and every job-token dispatch. */
export const ACTIONS_BOT = 'github-actions[bot]';
/** The only senders the dispatcher's non-Slack jobs act for (dispatcher.yml checks the same list). */
export const DISPATCH_SENDERS = [PROJECT_MANAGER, BOT, ACTIONS_BOT] as const;

/**
 * Kinds only one sender may send. `slack-restart` and `slack-pm-restart` come
 * from the dispatcher's `slack` job, on chesamel-bot's token; the #web-pm
 * kinds (`slack-pm-restart` and chesamel-bot's `resume`) stay chesamel-bot's
 * (the Project Manager's answer B on #1163) and since #1240 also need
 * chesamel-records' record of the Project Manager's press (proofNeeded()). `slack-check`
 * comes from review.yml's verdict job, on its job token. `restart` comes only
 * from the forwarder (the job token) or the Project Manager, never
 * chesamel-bot, whatever the payload's actor says.
 */
const SENDERS_FOR: Partial<Record<Kind, readonly string[]>> = {
  restart: [ACTIONS_BOT, PROJECT_MANAGER],
  'slack-restart': [BOT],
  'slack-pm-restart': [BOT],
  'slack-check': [BOT, ACTIONS_BOT],
  // #1289: a canary is started by chesamel-bot only (by hand, its workflows' own workflow_dispatch).
  canary: [BOT],
};

/** Why GitHub's sender may not send this kind, or null. */
export function senderProblem(kind: Kind, sender: string | null | undefined): string | null {
  const who = sender ?? '';
  if (!(DISPATCH_SENDERS as readonly string[]).includes(who)) return `sender ${JSON.stringify(who)} isn't ${DISPATCH_SENDERS.join(', ')}`;
  const only = SENDERS_FOR[kind];
  if (only && !only.includes(who)) return `${kind} from ${who}: only ${only.join(' or ')} sends it`;
  return null;
}

/** The forwarder's message for a restart made by taking `needs-human` off (engine.ts toPayload). */
export const unlabelMessage = (n: number) => `${NEEDS_HUMAN} removed from #${n}`;
/** The forwarder's message for a `paused` issue closed or unlabelled (engine.ts toPayload). */
export const resumeMessage = (n: number) => `#${n} no longer pauses the queue`;

/** The slack job's message for its #web-pm "resume" (slack-pm-close-pause-run.ts): every `paused` issue it closed. */
export const webPmResumeMessage = (ns: number[]) => `${ns.map((n) => `#${n}`).join(', ')} closed from #web-pm (#1047)`;

/** What the dispatcher must read again before it acts, from the payload's message. */
export type Proof =
  | { read: 'comment'; ticket: number; comment: number }
  | { read: 'unlabel'; ticket: number }
  | { read: 'resume'; issue: number }
  | { read: 'breaker-close'; issue: number }
  | { read: 'web-pm-resume'; issues: number[] }
  | { read: 'pm-reply'; ticket: number }
  | { read: 'none' }
  | { read: 'impossible'; problem: string };

/**
 * A `restart` always needs the Project Manager's own event, read again from
 * GitHub. A `resume` needs it unless chesamel-bot sent it. chesamel-bot's
 * #web-pm kinds (answer B on #1163) need chesamel-records' record of the
 * Project Manager's press since #1240: its `resume`, a "resume" record on
 * every `paused` issue the message names; its `slack-pm-restart`, their
 * #web-pm reply on the ticket.
 */
export function proofNeeded(p: Pick<Payload, 'kind' | 'ticket' | 'message'>, sender: string): Proof {
  const message = p.message ?? '';
  if (p.kind === 'restart') {
    const c = message.match(/\/issues\/(\d+)#issuecomment-(\d+)$/);
    if (c && Number(c[1]) === p.ticket) return { read: 'comment', ticket: p.ticket, comment: Number(c[2]) };
    if (p.ticket && message === unlabelMessage(p.ticket)) return { read: 'unlabel', ticket: p.ticket };
    return { read: 'impossible', problem: `restart of #${p.ticket} names neither the Project Manager's comment on it nor their taking ${NEEDS_HUMAN} off it` };
  }
  if (p.kind === 'resume' && sender === BOT) {
    const w = message.match(/^(#\d+(?:, #\d+)*) closed from #web-pm \(#1047\)$/);
    if (w) return { read: 'web-pm-resume', issues: [...w[1].matchAll(/#(\d+)/g)].map((m) => Number(m[1])) };
    return { read: 'impossible', problem: `resume from ${sender} names no ${PAUSED} issue the #web-pm "resume" closed` };
  }
  if (p.kind === 'resume') {
    const r = message.match(/^#(\d+) no longer pauses the queue$/);
    if (r) return { read: 'resume', issue: Number(r[1]) };
    // #1292: the Project Manager's own close of a `breaker` issue (engine.ts breakerClosedMessage()).
    const b = message.match(/^#(\d+) no longer holds the queue$/);
    if (b) return { read: 'breaker-close', issue: Number(b[1]) };
    return { read: 'impossible', problem: `resume from ${sender} names no ${PAUSED} issue the Project Manager closed or unlabelled` };
  }
  if (p.kind === 'slack-pm-restart') {
    if (p.ticket) return { read: 'pm-reply', ticket: p.ticket };
    return { read: 'impossible', problem: 'slack-pm-restart names no ticket' };
  }
  return { read: 'none' };
}

/** Only the fields of GitHub's issue events (`/issues/{n}/events`) these rules read. */
export interface IssueEvent {
  id?: number;
  event: string;
  actor: { login: string } | null;
  label?: { name: string } | null;
  created_at: string;
}

const newestFirst = (events: IssueEvent[]) =>
  [...events].sort((a, b) => (a.created_at === b.created_at ? (b.id ?? 0) - (a.id ?? 0) : a.created_at < b.created_at ? 1 : -1));

const isStop = (name: string | undefined) => name === NEEDS_INFO || name === NEEDS_HUMAN;

/**
 * A comment restart counts when the comment, read again from GitHub, is the
 * Project Manager's, on this ticket, and newer than the stop label it answers
 * (the newest `needs-info` or `needs-human` added), so an old answer can't be
 * replayed against a later stop.
 */
export function commentProblem(
  comment: { user: { login: string } | null; issue_url?: string; created_at: string } | null,
  ticket: number,
  events: IssueEvent[],
): string | null {
  if (!comment) return `the comment the restart of #${ticket} names isn't on GitHub`;
  if (comment.user?.login !== PROJECT_MANAGER) return `the comment the restart of #${ticket} names is ${comment.user?.login ?? 'nobody'}'s, not ${PROJECT_MANAGER}'s`;
  if (!(comment.issue_url ?? '').endsWith(`/issues/${ticket}`)) return `the comment the restart of #${ticket} names is on another issue`;
  const stop = newestFirst(events).find((e) => e.event === 'labeled' && isStop(e.label?.name));
  if (stop && comment.created_at < stop.created_at) return `${PROJECT_MANAGER}'s comment is older than #${ticket}'s newest ${stop.label?.name} (${stop.created_at}): it answers an earlier stop`;
  return null;
}

/** A restart by taking `needs-human` off counts when the newest `needs-human` event on the ticket is the Project Manager taking it off. */
export function unlabelProblem(ticket: number, events: IssueEvent[]): string | null {
  const last = newestFirst(events).find((e) => (e.event === 'labeled' || e.event === 'unlabeled') && e.label?.name === NEEDS_HUMAN);
  if (!last || last.event !== 'unlabeled') return `#${ticket}'s newest ${NEEDS_HUMAN} event isn't its removal`;
  if (last.actor?.login !== PROJECT_MANAGER) return `${NEEDS_HUMAN} was taken off #${ticket} by ${last.actor?.login ?? 'nobody'}, not ${PROJECT_MANAGER}`;
  return null;
}

/**
 * A resume from GitHub's side counts when the issue no longer pauses (closed,
 * or without the label) and the newest event that changed that was the
 * Project Manager closing it or taking `paused` off.
 */
export function resumeProblem(issue: { number: number; state: string; labels: { name: string }[] } | null, events: IssueEvent[]): string | null {
  if (!issue) return `the ${PAUSED} issue the resume names isn't on GitHub`;
  const n = issue.number;
  if (issue.state === 'open' && issue.labels.some((l) => l.name === PAUSED)) return `#${n} still pauses the queue`;
  const last = newestFirst(events).find(
    (e) => e.event === 'closed' || e.event === 'reopened' || ((e.event === 'labeled' || e.event === 'unlabeled') && e.label?.name === PAUSED),
  );
  if (!last || !(last.event === 'closed' || last.event === 'unlabeled')) return `#${n}'s newest pause event isn't a close or the ${PAUSED} label coming off`;
  if (last.actor?.login !== PROJECT_MANAGER) return `#${n} stopped pausing by ${last.actor?.login ?? 'nobody'}'s ${last.event}, not ${PROJECT_MANAGER}'s`;
  return null;
}

/**
 * #1292: a resume from the Project Manager's close of a `breaker` issue counts
 * when the issue is a `breaker` issue, is closed, and the newest close or
 * reopen on it was the Project Manager closing it. chesamel-bot's own close
 * (after a passing self-check) is never forwarded, and fails here too.
 */
export function breakerCloseProblem(issue: { number: number; state: string; labels: { name: string }[] } | null, events: IssueEvent[]): string | null {
  if (!issue) return `the ${BREAKER} issue the resume names isn't on GitHub`;
  const n = issue.number;
  if (!issue.labels.some((l) => l.name === BREAKER)) return `#${n} isn't a ${BREAKER} issue`;
  if (issue.state !== 'closed') return `#${n} is still open`;
  const last = newestFirst(events).find((e) => e.event === 'closed' || e.event === 'reopened');
  if (!last || last.event !== 'closed') return `#${n}'s newest close or reopen isn't a close`;
  if (last.actor?.login !== PROJECT_MANAGER) return `#${n} was closed by ${last.actor?.login ?? 'nobody'}, not ${PROJECT_MANAGER}`;
  return null;
}

type RecordComment ={ user: { login: string } | null; body: string | null; created_at: string };

/**
 * #1240 (Q2, Q3): chesamel-bot's #web-pm `resume` counts, for one issue it
 * names, when that issue no longer pauses and carries chesamel-records'
 * record of the Project Manager's "resume" newer than the pause it lifts
 * (resumeRecordProblem(), the rule pause.yml uses too).
 */
export function webPmResumeProblem(
  issue: { number: number; state: string; labels: { name: string }[]; created_at?: string | null } | null,
  events: IssueEvent[],
  comments: RecordComment[],
): string | null {
  if (!issue) return `the ${PAUSED} issue the #web-pm resume names isn't on GitHub`;
  if (issue.state === 'open' && issue.labels.some((l) => l.name === PAUSED)) return `#${issue.number} still pauses the queue`;
  return resumeRecordProblem(issue, events, comments);
}

/**
 * #1240 (Q1 to Q3): chesamel-bot's `slack-pm-restart` counts when the ticket
 * carries chesamel-records' copy of the Project Manager's #web-pm reply
 * (PM_REPLY_MARK), newer than its newest stop label, the replay rule
 * commentProblem() uses for their GitHub comment. chesamel-bot's copy never
 * counts.
 */
export function pmReplyProblem(ticket: number, events: IssueEvent[], comments: RecordComment[]): string | null {
  const reply = comments.filter((c) => c.user?.login === RECORDS_LOGIN && isPmReply(c.body)).sort((a, b) => a.created_at.localeCompare(b.created_at)).at(-1);
  if (!reply) return `#${ticket} has no ${RECORDS_LOGIN} record of the Project Manager's reply in #web-pm`;
  const stop = newestFirst(events).find((e) => e.event === 'labeled' && isStop(e.label?.name));
  if (stop && reply.created_at < stop.created_at) return `the newest ${RECORDS_LOGIN} record of the Project Manager's #web-pm reply on #${ticket} is older than its newest ${stop.label?.name} (${stop.created_at}): it answers an earlier stop`;
  return null;
}
