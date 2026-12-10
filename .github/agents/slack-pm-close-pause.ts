// #web-pm: "close" an alert issue, and "pause" or "resume" the team (#1047,
// ADR-0018 decision 6): the rules and words, plain logic with no network. The
// `slack` job's side is slack-pm-close-pause-run.ts, registered in
// slack-pm-receive.ts (PM_THREAD_COMMANDS and PM_COMMANDS). Only the Project
// Manager's member ID gets here (pmStep()); anyone else's message is recorded
// only, as before.

import { BOT, PAUSED, PRODUCTION_RED, toPayload } from './engine.ts';
import { ghSafe } from './slack-summary.ts';
import { CONSOLIDATION_FAILED, type PmItemKind } from './slack-pm.ts';

/** A word typed alone: case, spaces and trailing punctuation ignored, nothing else in it. */
const alone = (word: string) => (text: string) => new RegExp(`^\\s*${word}\\s*[.!?]*\\s*$`, 'i').test(text);
export const isCloseCommand = alone('close');
export const isPauseCommand = alone('pause');
export const isResumeCommand = alone('resume');

/** The item kinds whose issue "close" closes, each with the label its issue must still carry. */
export const CLOSABLE: Partial<Record<PmItemKind, string>> = { 'production-red': PRODUCTION_RED, 'consolidation-failed': CONSOLIDATION_FAILED };
/** "close" in this item's thread is the command; in any other item's thread it is a reply, copied as before. */
export const closesItem = (text: string, kind: PmItemKind) => isCloseCommand(text) && kind in CLOSABLE;

/** The comment on the issue "close" closes, as chesamel-bot (the ticket's words). */
export const closedInSlack = (name: string) => `Closed in Slack by ${ghSafe(name)}.`;

/**
 * What "close" does with its item's issue, as GitHub has it now (null when it
 * can't be found): closes it only while it is an open issue still carrying its
 * kind's label, else says why not.
 */
export function closeStep(o: { kind: PmItemKind; number: number; issue: { pr: boolean; state: string; labels: string[] } | null }): { do: 'close' } | { do: 'reply'; text: string } {
  const label = CLOSABLE[o.kind];
  if (!label) return { do: 'reply', text: CLOSE_REPLY.notClosable };
  if (!o.issue || o.issue.pr) return { do: 'reply', text: CLOSE_REPLY.notFound(o.number) };
  if (o.issue.state !== 'open') return { do: 'reply', text: CLOSE_REPLY.already(o.number) };
  if (!o.issue.labels.includes(label)) return { do: 'reply', text: CLOSE_REPLY.notLabelled(o.number, label) };
  return { do: 'close' };
}

export const CLOSE_REPLY = {
  notClosable: '"close" closes a production-red or Consolidation alert only, so nothing was closed.',
  notFound: (n: number) => `I couldn't find issue #${n}, so nothing was closed.`,
  already: (n: number) => `#${n} is already closed.`,
  notLabelled: (n: number, label: string) => `#${n} no longer carries \`${label}\`, so nothing was closed.`,
  /** #218: closing never lifts the production hold by itself (productionHold() in .github/policy/hold.ts). */
  closed: (n: number, kind: PmItemKind) =>
    kind === 'production-red'
      ? `Closed #${n}. New work starts again once a production check has passed on main's head; until one has, the hold stays (#218).`
      : `Closed #${n}.`,
} as const;

/** The `paused` issue "pause" opens, as chesamel-bot. */
export function pausedIssue(name: string): { title: string; body: string; labels: string[] } {
  return {
    title: `Paused from Slack by ${ghSafe(name)}`,
    body: `The Project Manager (${ghSafe(name)}) paused the team in #web-pm (ADR-0018 decision 6, #1047). While this issue is open and labelled \`${PAUSED}\`, no new ticket starts and a restart waits; work already running finishes (#632). "resume" in #web-pm closes it, as does closing it here.`,
    labels: [PAUSED],
  };
}

export const PAUSE_REPLY = {
  paused: (n: number) => `Paused: #${n} is open, so no new ticket starts and a restart waits. Work already running finishes. Say "resume" to start again.`,
  already: (n: number) => `Already paused by #${n}, so nothing changed. Say "resume" to start again.`,
  resumed: (ns: number[]) => `Resumed: closed ${ns.map((n) => `#${n}`).join(', ')}. Restarts that waited run now, then new tickets start.`,
  notPaused: 'Not paused, so there is nothing to resume.',
} as const;

/**
 * Whether the forwarder carries a resume for chesamel-bot's close of this
 * `paused` issue: its own rule (engine.ts toPayload) read on the event GitHub
 * sends for that close. When it doesn't, the `slack` job sends kind `resume`
 * itself (the ticket's Settled decision), so resume always reaches the
 * dispatcher, and the job and the forwarder never both send it. Since #1163
 * the forwarder carries only the Project Manager's own close, so this is
 * always false and the job always sends it.
 */
export function forwardsResume(closed: { number: number; labels: { name: string }[]; user?: { login: string } }): boolean {
  return toPayload('issues', { action: 'closed', sender: { login: BOT }, issue: closed })?.kind === 'resume';
}
