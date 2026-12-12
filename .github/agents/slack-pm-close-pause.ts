// #web-pm: "close" an alert issue, and "pause" or "resume" the team (#1047,
// ADR-0018 decision 6): the rules and words, plain logic with no network. The
// `slack` job's side is slack-pm-close-pause-run.ts, registered in
// slack-pm-receive.ts (PM_THREAD_COMMANDS and PM_COMMANDS). Only the Project
// Manager's member ID gets here (pmStep()); anyone else's message is recorded
// only, as before.

import { BOT, PAUSED, PRODUCTION_RED, toPayload } from './engine.ts';
import { RECORDS_LOGIN } from './slack-approved.ts';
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

// ---------------------------------------------------------------- the press's record (#1249)
//
// #1249 (#1199 part 3, ADR-0019 decision 2 as narrowed on #1131): each
// "pause", "resume" and "close" press leaves a record on the issue it acts on,
// written with chesamel-records' token (slack-records.ts postRecord, which
// adds the run and press line, #1179), so a reader (#1240: pause.yml and the
// dispatcher's resume, resumeRecordProblem() below) can tell the Project Manager's press from any
// chesamel-bot close. chesamel-bot still opens and closes the issues; only the
// record is chesamel-records'. Its first line names the press and the issue:
//
//   <!-- slack-pm-press: resume #150 -->
//   Resumed from Slack by <first name>.

/** The three #web-pm presses that leave a record. */
export const PM_PRESSES = ['pause', 'resume', 'close'] as const;
export type PmPress = (typeof PM_PRESSES)[number];

/** The record's first line, for one press on one issue (slack-records.ts RECORD_MARKS holds its prefix). */
export const pmPressMark = (press: PmPress, issue: number) => `<!-- slack-pm-press: ${press} #${issue} -->`;

const PRESS_WORDS: Record<PmPress, (name: string) => string> = {
  pause: (name) => `Paused from Slack by ${name}.`,
  resume: (name) => `Resumed from Slack by ${name}.`,
  close: closedInSlack,
};
const PRESS_WHY: Record<PmPress, string> = {
  pause: 'With "pause" in #web-pm, which opened this issue.',
  resume: 'With "resume" in #web-pm, which closes this issue next.',
  close: 'With "close" in this alert\'s thread in #web-pm, which closes this issue next.',
};

/** A name on the record's second line: ghSafe() (no `<`, no @mention) and never an HTML comment's end either. */
const recordName = (name: string) => ghSafe(name).replace(/-->/g, '--&gt;').slice(0, 60);

/** The record of one press, posted on `issue` with chesamel-records' token (slack-records.ts postRecord). */
export function pmPressRecord(o: { press: PmPress; issue: number; name: string }): string {
  if (!PM_PRESSES.includes(o.press)) throw new Error(`not a #web-pm press: ${JSON.stringify(o.press)}`);
  if (!Number.isInteger(o.issue) || o.issue < 1) throw new Error(`bad issue number for a press record: ${JSON.stringify(o.issue)}`);
  const who = PRESS_WORDS[o.press](recordName(o.name));
  return [pmPressMark(o.press, o.issue), who, '', `${PRESS_WHY[o.press]} Recorded by chesamel-records (ADR-0019 decision 2, #1249).`].join('\n');
}

/**
 * Who made `press` on `issue`, from the issue's comments: the first name and
 * time of chesamel-records' newest record whose first line is that press's
 * marker for that issue, or null. A copy posted by chesamel-bot, or anyone but
 * chesamel-records, never counts; nor does a record for another press or issue.
 */
export function pmPressBy(
  comments: { user: { login: string } | null; body: string | null; created_at?: string }[],
  press: PmPress,
  issue: number,
): { name: string; at: string | null } | null {
  const mark = pmPressMark(press, issue);
  const last = comments.filter((c) => c.user?.login === RECORDS_LOGIN && (c.body ?? '').replace(/\r\n/g, '\n').split('\n')[0] === mark).at(-1);
  if (!last) return null;
  const line = (last.body ?? '').replace(/\r\n/g, '\n').split('\n')[1] ?? '';
  const name = line.match(/^(?:Paused from Slack|Resumed from Slack|Closed in Slack) by (.+)\.$/)?.[1]?.trim() || 'the Project Manager';
  return { name, at: last.created_at ?? null };
}

/** Only the fields of GitHub's issue events (`/issues/{n}/events`) pausedSince() reads. */
export interface PauseIssueEvent {
  id?: number;
  event: string;
  label?: { name: string } | null;
  created_at: string;
}

/**
 * When `issue`'s current pause began: its newest `paused` label or reopen
 * (pause.yml's put-back reopens it), else the issue's own creation. Null when
 * none is known.
 */
export function pausedSince(createdAt: string | null | undefined, events: PauseIssueEvent[]): string | null {
  const starts = events.filter((e) => e.event === 'reopened' || (e.event === 'labeled' && e.label?.name === PAUSED)).map((e) => e.created_at);
  return [...starts, ...(createdAt ? [createdAt] : [])].sort().at(-1) ?? null;
}

/**
 * #1240 (ADR-0019 decision 2, Q2 and Q3 on #1240): why chesamel-bot's close
 * of `paused` issue `issue` isn't the Project Manager's "resume" in #web-pm,
 * or null when it is: chesamel-records' record of that press on that issue
 * (pmPressBy()), newer than the pause it lifts (pausedSince()), so an older
 * genuine record never counts again after a reopen. Read by pause.yml
 * (pause-rules.ts pauseStep()) and the dispatcher's `resume` from chesamel-bot
 * (dispatch-sender.ts webPmResumeProblem()).
 */
export function resumeRecordProblem(
  issue: { number: number; created_at?: string | null },
  events: PauseIssueEvent[],
  comments: { user: { login: string } | null; body: string | null; created_at?: string }[],
): string | null {
  const n = issue.number;
  const record = pmPressBy(comments, 'resume', n);
  if (!record) return `#${n} has no ${RECORDS_LOGIN} record of the Project Manager's "resume" in #web-pm`;
  const since = pausedSince(issue.created_at, events);
  if (!record.at || (since && record.at <= since)) return `#${n}'s newest ${RECORDS_LOGIN} "resume" record (${record.at ?? 'no time'}) is older than the pause it would lift (${since})`;
  return null;
}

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
