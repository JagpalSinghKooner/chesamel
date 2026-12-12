// #web-pm, the Project Manager's channel (#865, ADR-0016 decisions 14 to 16):
// the rules, plain logic with no network. What reaches the Project Manager is
// posted there as one top-level message per item, each linking its ticket or
// pull request; its thread holds the answer, and GitHub stays the record.
//
//   kind             posted by                                   buttons
//   question         status.yml `web-pm` (needs-info)            none: reply in the thread
//   needs-human      status.yml `web-pm` (needs-human)           none: reply in the thread
//   production-red   status.yml `web-pm` (its needs-human)       none; "close" in its thread closes it (#1047)
//   consolidation-failed  consolidation.yml Alert (#373): opened,  none; "close" as above
//                    failed again, or a later run succeeded
//   pr-waiting       review.yml `web-pm` (their list, after a    Approve, for the head
//                    green Agent review, or an undo),            it was posted for
//                    pr-check-apply.ts (a Slack request's change
//                    waiting for their press, or on their list,
//                    with its Preview)
//   lesson           consolidation.yml Apply, one per Lesson     Approve, Reject
//   live             slack-live.ts, a Slack request's change     Undo (#970, slack-undo.ts)
//                    once production passed on it
//   (relay alert)    the Worker itself (worker/src/relay.ts)     none
//   (breaker)        dispatcher.yml canary-watch (#1290), once,  none; "resume" closes it
//                    a plain message (canary-hold.ts breakerText)
//
// Each item carries Slack message metadata (PM_EVENT_TYPE: its kind and
// number), which the `slack` job reads back from the thread's first message
// (conversations.replies) to know which ticket a reply answers.
//
// Who counts (decision 14): only a Slack member ID marked `Project Manager`
// in people.json acts here. Their reply in an item's thread is written to the
// ticket as chesamel-records (#1240), quoting it, and restarts it exactly as their own
// GitHub comment would (engine.ts toPayload's issue_comment rule: an issue,
// not a pull request, carrying `needs-info` or `needs-human`), by kind
// `slack-pm-restart`. Anyone else's message is recorded only.
//
// What a button may approve (decision 15): Approve on a pull request records
// "Approved in Slack by <first name>" (.github/policy/slack-approved.ts
// webPmApprovalRecord, the Project Manager's own `slack-approved-pm` record),
// which the `Policy check` trusts for every approval wait on that head, their
// list (PM_ONLY_PATHS) included since #1046 (ADR-0018 decision 3): an item on
// their list quotes the pull request's "For the Project Manager" section, else
// names the files on their list it touches (pmListOf). Lessons (Pre-settled on #865): Approve and Reject are
// recorded on the Lesson pull request, a Reject drops it (consolidation-pr.ts).
// #1048 (ADR-0018 decision 5): once every Lesson has an answer, the job that
// records the last one turns on auto-merge (lesson-auto-merge.ts), and the
// `Policy check` counts the answers as their approval when only Lessons and
// Diary entries change (.github/policy/lessons.ts), so it merges by itself.
//
// Extending it (#970 Undo, #971 "add @Priya", #972 Update/Skip): a new kind
// of item is a PmItemKind here and a message from pmItemMessage(); a new
// button is an action id in PM_ACTION and a handler in PM_BUTTONS
// (slack-pm-receive.ts); a new typed command is an entry in PM_COMMANDS
// (top-level) or PM_THREAD_COMMANDS (typed in an item's thread, tried before
// the reply is copied), also in slack-pm-receive.ts. pmStep() below already
// sends every button, top-level message and thread reply from the Project
// Manager there.

import { BREAKER, NEEDS_HUMAN, NEEDS_INFO, PM_REPLY_MARK } from './engine.ts';
import { PM_KIND, ghSafe, slackSafe } from './slack-summary.ts';
import type { Channel, Person } from './slack-intake.ts';
import { postToSlack } from './slack.ts';
import { RECORDS_LOGIN } from './slack-approved.ts';
import { PIN, lessonPin } from '../policy/lessons.ts';

/** Slack message metadata's `event_type` on every #web-pm item (Slack: lower case, letters and underscores). */
export const PM_EVENT_TYPE = 'chesamel_web_pm';

/** The kinds of item (#865). #970 added `live`, #373 `consolidation-failed`; #972 adds `skills-update`. */
export const PM_ITEM_KINDS = ['question', 'needs-human', 'production-red', 'pr-waiting', 'lesson', 'live', 'consolidation-failed'] as const;
export type PmItemKind = (typeof PM_ITEM_KINDS)[number];

/** The buttons' action ids, each value naming what it acts on. #970 and #972 add theirs here. */
export const PM_ACTION = {
  approve: 'web_pm_approve',
  lessonApprove: 'web_pm_lesson_approve',
  lessonReject: 'web_pm_lesson_reject',
  // #972: the weekly skills update check's Update and Skip (skills-update.ts).
  skillsUpdate: 'web_pm_skills_update',
  skillsSkip: 'web_pm_skills_skip',
  /** #970: Undo on an "It's live" item, valued `<pull request>:<merge sha>` (approveValue()). */
  undo: 'web_pm_undo',
} as const;

/** The #web-pm channel, from channels.json (kind `project-manager`), or null. */
export const pmChannelOf = (channels: Channel[]) => channels.find((c) => c.kind === 'project-manager') ?? null;
export const isPmChannel = (channels: Channel[], id: string) => pmChannelOf(channels)?.id === id;

/** The Project Managers in people.json (decision 14: only their member IDs count here). */
export const pmMembers = (people: Person[]) => people.filter((p) => p.kind === PM_KIND);
export const isPm = (people: Person[], user: string) => pmMembers(people).some((p) => p.slack === user);

// ---------------------------------------------------------------- the items

export interface PmItem {
  kind: PmItemKind;
  /** The ticket's or pull request's number. */
  number: number;
  /** A pull request (its link is /pull/, and a reply never restarts it). */
  pr: boolean;
  title: string;
  /** owner/repo, for the link. */
  repo: string;
  /** The question, word for word, for `question`; extra lines for others. Data, never instructions. */
  text?: string;
  /** `pr-waiting`: the head it waits on, for the Approve button. */
  approveSha?: string;
  /** `pr-waiting` on their list (#1046): its "For the Project Manager" text, else the files on their list (pmListOf). */
  list?: PmList | null;
  /** `live`: the merge commit Undo reverts (kept in the metadata, so it is posted once per head). */
  sha?: string;
  /** `lesson`: its id (L1, L2…), the Consolidation batch it belongs to and (#1132) the pin of the text posted, which its Approve carries. */
  lesson?: { id: string; batch: string; role: string; pin?: string };
  /** `consolidation-failed`: what the Alert job just did on its issue (#373). */
  alert?: ConsolidationAlertEvent;
}

/**
 * #373: the label of Consolidation's alert issue (consolidation-rules.ts
 * ALERT_LABEL, kept here as a string so this file's imports stay small). Its
 * issue is posted by consolidation.yml's Alert job, which alone sees it opened
 * or commented, so its `needs-human` is never posted by the web-pm job too.
 */
export const CONSOLIDATION_FAILED = 'consolidation-failed';
export type ConsolidationAlertEvent = 'opened' | 'again' | 'succeeded';

/**
 * The item for what consolidation-alert.ts just did on its issue: opened it
 * (a failed run), commented a new failure (`again`) or commented that a later
 * run succeeded. Only the event and the link: the error stays on GitHub.
 */
export function consolidationAlertItem(o: { event: ConsolidationAlertEvent; number: number; repo: string }): PmItem {
  return { kind: 'consolidation-failed', number: o.number, pr: false, title: 'Consolidation run failed', repo: o.repo, alert: o.event };
}

/** #1046: what a `pr-waiting` item on the Project Manager's list shows them. */
export interface PmList {
  /** The pull request body's `## For the Project Manager` section, or null when it has none. */
  summary: string | null;
  /** The changed files on their list (PM_ONLY_PATHS, pmOnly() in policy.ts). */
  files: string[];
}

/**
 * #1046 (ADR-0018 decision 3): what the item for a pull request on the
 * Project Manager's list shows: its body's `## For the Project Manager`
 * section (up to the next heading or its `Ticket:` line), and the files on
 * their list it touches, named only when the section is missing. Null when it
 * touches nothing on their list.
 */
export function pmListOf(body: string | null | undefined, listFiles: string[]): PmList | null {
  if (!listFiles.length) return null;
  const lines = (body ?? '').replace(/\r\n/g, '\n').split('\n');
  const start = lines.findIndex((l) => /^##\s+For the Project Manager\s*$/i.test(l));
  let summary: string | null = null;
  if (start >= 0) {
    const rest = lines.slice(start + 1);
    const end = rest.findIndex((l) => /^#{1,6}\s/.test(l) || /^\s*(\*\*)?Ticket:/.test(l));
    summary = (end < 0 ? rest : rest.slice(0, end)).join('\n').trim() || null;
  }
  return { summary, files: listFiles };
}

const SHA = /^[0-9a-f]{40}$/;
const LESSON_ID = /^L\d{1,3}$/;
const BATCH = /^\d{4}-\d{2}-\d{2}(?:-\d+)?$/;

/** The item's GitHub link. */
export const itemUrl = (i: Pick<PmItem, 'repo' | 'number' | 'pr'>) => `https://github.com/${i.repo}/${i.pr ? 'pull' : 'issues'}/${i.number}`;

/** At most this much of a question or a Lesson goes in the message; the link has the rest. */
export const TEXT_MAX = 1500;
const clip = (s: string) => (s.length > TEXT_MAX ? `${s.slice(0, TEXT_MAX - 1)}…` : s);
const oneLine = (s: string) => slackSafe(s.replace(/\s+/g, ' ')).slice(0, 200);

export const PM_REPLY_HINT = 'Reply in this thread to answer: your reply goes on the ticket and restarts it, as your GitHub comment would.';

/** The lead line of each kind. */
function lead(i: PmItem): string {
  const link = `<${itemUrl(i)}|${i.pr ? 'pull request ' : ''}#${i.number}>`;
  const title = oneLine(i.title);
  switch (i.kind) {
    case 'question':
      return `Question for you on ${link}: *${title}*`;
    case 'needs-human':
      return `${link} needs you: *${title}*`;
    case 'production-red':
      return `Production is red: ${link} *${title}*. The site was rolled back to the last good deploy; new work waits until it is fixed.`;
    case 'pr-waiting':
      return `${link} waits for your Approve: *${title}*`;
    case 'consolidation-failed':
      return i.alert === 'succeeded'
        ? `A later Consolidation run succeeded (${link}). Close the issue when you are done with it.`
        : i.alert === 'again'
          ? `Consolidation failed again (${link}), so it posted nothing. The error and the run are in the issue's latest comment.`
          : `Consolidation failed (${link}), so it posted nothing. The error and the run are on the issue; the next due check retries, or start one from the Consolidation workflow.`;
    case 'live':
      return `It's live: ${link} *${title}* is now on the website.`;
    case 'lesson':
      return `Lesson ${i.lesson!.id} for ${/^company/i.test(i.lesson!.role) ? 'every Role' : `the ${oneLine(i.lesson!.role)}`}, from Consolidation ${i.lesson!.batch} (${link}): *${title}*`;
  }
}

/** What the Project Manager's list holds, in plain words. */
const PM_LIST_WORDS = 'a gate, code that runs with secrets, a dependency file, a deleted or renamed page, URLs and redirects, or forms and HubSpot';
/** At most this many files are named when the pull request has no "For the Project Manager" section. */
export const LIST_FILES_MAX = 10;

/** #1046: the "For the Project Manager" section, quoted, else the files on their list it touches. */
function listText(list: PmList, quote: (s: string) => string): string {
  if (list.summary?.trim()) return `\n*For the Project Manager:*${quote(list.summary)}`;
  const shown = list.files.slice(0, LIST_FILES_MAX).map((f) => `\`${slackSafe(f).replace(/`/g, "'")}\``);
  const more = list.files.length > LIST_FILES_MAX ? ` and ${list.files.length - LIST_FILES_MAX} more` : '';
  return `\nIt has no "For the Project Manager" summary. The files on your list it touches: ${shown.join(', ')}${more}.`;
}

/** The value a pull request's Approve carries: `<pull request>:<head sha>`. */
export const approveValue = (pr: number, sha: string) => `${pr}:${sha}`;
export function parseApproveValue(v: string): { pr: number; sha: string } | null {
  const m = v.match(/^([1-9]\d*):([0-9a-f]{40})$/);
  return m ? { pr: Number(m[1]), sha: m[2] } : null;
}

/** The value a Lesson's Approve and Reject carry: `<pull request>:<batch>:<Lesson id>`, then (#1132) `:<pin>` of the text posted. */
export const lessonValue = (pr: number, batch: string, id: string, pin?: string) => `${pr}:${batch}:${id}${pin ? `:${pin}` : ''}`;
export function parseLessonValue(v: string): { pr: number; batch: string; id: string; pin?: string } | null {
  const m = v.match(/^([1-9]\d*):(\d{4}-\d{2}-\d{2}(?:-\d+)?):(L\d{1,3})(?::([0-9a-f]{64}))?$/);
  return m ? { pr: Number(m[1]), batch: m[2], id: m[3], ...(m[4] ? { pin: m[4] } : {}) } : null;
}

/** Slack's message metadata for an item, read back by pmItemOf(). */
export const itemMetadata = (i: PmItem) => {
  const sha = i.approveSha ?? i.sha;
  return { event_type: PM_EVENT_TYPE, event_payload: { kind: i.kind, number: i.number, pr: i.pr, ...(sha ? { sha } : {}) } };
};

/**
 * Whether #web-pm's recent messages (conversations.history) already hold this
 * item: the bot's message whose metadata names the same kind, number and head.
 * How a pull request waiting on the Project Manager's list is posted once per
 * head without writing anything to GitHub.
 */
export function alreadyPosted(messages: { bot_id?: string; metadata?: { event_type?: string; event_payload?: unknown } }[], i: Pick<PmItem, 'kind' | 'number'> & { sha?: string }): boolean {
  return messages.some((m) => {
    const p = m.metadata?.event_payload as { kind?: unknown; number?: unknown; sha?: unknown } | undefined;
    return !!m.bot_id && m.metadata?.event_type === PM_EVENT_TYPE && p?.kind === i.kind && p?.number === i.number && (p?.sha ?? undefined) === i.sha;
  });
}

/** One #web-pm message: its text (the notification's fallback), its blocks and its metadata. */
export function pmItemMessage(i: PmItem): { text: string; blocks: unknown[]; metadata: ReturnType<typeof itemMetadata> } {
  if (!Number.isInteger(i.number) || i.number < 1) throw new Error(`bad number ${JSON.stringify(i.number)}`);
  if (i.approveSha !== undefined && !SHA.test(i.approveSha)) throw new Error(`bad head commit ${JSON.stringify(i.approveSha)}`);
  if (i.sha !== undefined && !SHA.test(i.sha)) throw new Error(`bad head commit ${JSON.stringify(i.sha)}`);
  if (i.kind === 'lesson' && (!i.lesson || !LESSON_ID.test(i.lesson.id) || !BATCH.test(i.lesson.batch))) throw new Error('a lesson item needs its id and batch');
  if (i.lesson?.pin !== undefined && !PIN.test(i.lesson.pin)) throw new Error(`bad Lesson pin ${JSON.stringify(i.lesson.pin)}`);
  const head = lead(i);
  const quote = (s: string) => `\n>${clip(slackSafe(s)).replace(/\n/g, '\n>')}`;
  const body = (i.text?.trim() ? quote(i.text) : '') + (i.kind === 'pr-waiting' && i.list ? listText(i.list, quote) : '');
  const tail =
    i.kind === 'question' || i.kind === 'needs-human'
      ? `\n${PM_REPLY_HINT}`
      : i.kind === 'pr-waiting' && i.approveSha
        ? `\nPress Approve to approve its head \`${i.approveSha.slice(0, 7)}\` as the Project Manager.${i.list ? ` It touches your list (${PM_LIST_WORDS}), and your Approve here counts for that too (ADR-0018).` : ''}`
        : i.kind === 'live'
          ? '\nPress Undo, or reply "undo" in this thread, to take it back: its Role builds the reverse as a new pull request, which passes every check and waits for your Approve (ADR-0016 decision 34, #970).'
        : i.kind === 'lesson'
          ? '\nApprove keeps it; Reject drops it from the Lesson pull request. Once every Lesson has an answer, the pull request merges by itself (ADR-0018).'
          : '';
  const text = `${head}${body}${tail}`;
  const button = (action_id: string, label: string, value: string, style?: 'primary' | 'danger') => ({ type: 'button', action_id, text: { type: 'plain_text', text: label }, value, ...(style ? { style } : {}) });
  const buttons =
    i.kind === 'pr-waiting' && i.approveSha
      ? [button(PM_ACTION.approve, 'Approve', approveValue(i.number, i.approveSha), 'primary')]
      : i.kind === 'lesson'
        ? [button(PM_ACTION.lessonApprove, 'Approve', lessonValue(i.number, i.lesson!.batch, i.lesson!.id, i.lesson!.pin), 'primary'), button(PM_ACTION.lessonReject, 'Reject', lessonValue(i.number, i.lesson!.batch, i.lesson!.id, i.lesson!.pin), 'danger')]
        : i.kind === 'live' && i.sha
          ? [button(PM_ACTION.undo, 'Undo', approveValue(i.number, i.sha), 'danger')]
          : [];
  const blocks: unknown[] = [{ type: 'section', text: { type: 'mrkdwn', text } }];
  if (buttons.length) blocks.push({ type: 'actions', block_id: `web_pm_${i.kind}_${i.number}${i.lesson ? `_${i.lesson.id}` : ''}`, elements: buttons });
  return { text, blocks, metadata: itemMetadata(i) };
}

/** Posts one item as a new top-level message in #web-pm (channels.json); returns its `ts`. */
export async function postPmItem(channels: Channel[], item: PmItem, token: string, post: typeof postToSlack = postToSlack): Promise<string> {
  const channel = pmChannelOf(channels);
  if (!channel) throw new Error('channels.json has no project-manager channel (#web-pm)');
  return post({ channel: channel.id, ...pmItemMessage(item) }, token);
}

/**
 * The item a #web-pm thread is about, from its first message as
 * conversations.replies gives it: only a bot's message carrying our metadata
 * counts, so a person's top-level post is never an item. Null otherwise.
 */
export function pmItemOf(parent: { bot_id?: string; metadata?: { event_type?: string; event_payload?: unknown } } | null | undefined): { kind: PmItemKind; number: number; pr: boolean } | null {
  if (!parent?.bot_id || parent.metadata?.event_type !== PM_EVENT_TYPE) return null;
  const p = parent.metadata.event_payload as { kind?: unknown; number?: unknown; pr?: unknown } | undefined;
  if (!p || !(PM_ITEM_KINDS as readonly unknown[]).includes(p.kind) || !Number.isInteger(p.number) || (p.number as number) < 1 || typeof p.pr !== 'boolean') return null;
  return { kind: p.kind as PmItemKind, number: p.number as number, pr: p.pr };
}

/**
 * What a `needs-info` or `needs-human` label (added by chesamel-bot) puts in
 * #web-pm (status.yml's `web-pm` job, slack-pm-post.ts). A Slack request's
 * question for its Requester is asked in the request's thread instead
 * (slack-progress.ts, #936), so it is skipped here: a Role ticket whose stop
 * comment puts it to the Requester, or a request whose intake round is the
 * Requester's (its state's stage `question`). Everything else that waits is
 * the Project Manager's.
 */
export function labelItem(o: {
  label: string;
  number: number;
  pr: boolean;
  title: string;
  labels: string[];
  repo: string;
  /** The ticket is a `slack-request` itself; `stage` is its state's stage. */
  slackRequest?: { stage: string | null } | null;
  /** The ticket's parent is a `slack-request`. */
  slackChild?: boolean;
  /** The stop comment's question for the Requester, when it is theirs (audience.ts requesterQuestion); null when it is the Project Manager's. */
  requesterQuestion?: string | null;
  /** The stop comment, word for word, when there is one. */
  question?: string | null;
}): { do: 'post'; item: PmItem } | { do: 'skip'; why: string } {
  if (o.label !== NEEDS_INFO && o.label !== NEEDS_HUMAN) return { do: 'skip', why: `${o.label} isn't needs-info or needs-human` };
  const base = { number: o.number, pr: o.pr, title: o.title, repo: o.repo };
  if (o.label === NEEDS_HUMAN && o.labels.includes(CONSOLIDATION_FAILED)) return { do: 'skip', why: "a consolidation-failed issue is posted by Consolidation's Alert job (#373)" };
  // #1290: one #web-pm item per breaker, posted by the dispatcher's canary-watch job with the issue.
  if (o.label === NEEDS_HUMAN && o.labels.includes(BREAKER)) return { do: 'skip', why: "a breaker issue is posted by the dispatcher's canary-watch job (#1290)" };
  if (o.label === NEEDS_HUMAN) return { do: 'post', item: { ...base, kind: o.labels.includes('production-red') ? 'production-red' : 'needs-human', ...(o.question ? { text: o.question } : {}) } };
  if (o.slackRequest && o.slackRequest.stage !== 'pm-question') return { do: 'skip', why: "the request's question is for its Requester, asked in its thread (#921)" };
  if (o.slackChild && o.requesterQuestion) return { do: 'skip', why: 'the question is for the Requester, asked in the request thread (#936)' };
  return { do: 'post', item: { ...base, kind: 'question', ...(o.question ? { text: o.question } : {}) } };
}

// ---------------------------------------------------------------- what comes in

/** A `slack` payload as slack-rules.ts checks it, the fields read here. */
export interface PmPayload {
  message: string;
  slack: { channel: string; thread: string; user: string; reply: boolean; action?: { id: string; value: string } };
}

/**
 * What the `slack` job does with something from #web-pm (decision 14):
 * - `ignore`: not the Project Manager's, recorded only;
 * - `button`: a button click, handled by its action id (PM_BUTTONS);
 * - `command`: a new top-level message, matched against PM_COMMANDS;
 * - `reply`: a reply in an item's thread (PM_THREAD_COMMANDS first, then
 *   written to the item's ticket, pmReplyStep()).
 */
export type PmStep = { do: 'ignore'; why: string } | { do: 'button'; id: string; value: string } | { do: 'command'; text: string } | { do: 'reply'; text: string };

export function pmStep(p: PmPayload, people: Person[]): PmStep {
  if (!isPm(people, p.slack.user)) return { do: 'ignore', why: "only the Project Manager acts in #web-pm (ADR-0016 decision 14); someone else's message is recorded only" };
  if (p.slack.action) return { do: 'button', id: p.slack.action.id, value: p.slack.action.value };
  if (!p.slack.reply) return { do: 'command', text: p.message };
  return { do: 'reply', text: p.message };
}

/**
 * The Project Manager's reply in an item's thread (decision 14): always
 * written on the ticket or pull request (GitHub is the record), and the ticket
 * restarted exactly when their own GitHub comment would restart it: an issue,
 * not a pull request, carrying `needs-info` or `needs-human` (engine.ts
 * toPayload). The thread is told which.
 */
export function pmReplyStep(o: { item: { number: number; pr: boolean }; target: { pr: boolean; labels: string[] } }): { restart: boolean; text: string } {
  const restart = !o.target.pr && o.target.labels.some((l) => l === NEEDS_INFO || l === NEEDS_HUMAN);
  return { restart, text: restart ? PM_REPLY.restarted(o.item.number) : PM_REPLY.written(o.item.number, o.target.pr) };
}

export const PM_REPLY = {
  restarted: (n: number) => `Written on #${n} as your answer, and it restarts.`,
  written: (n: number, pr: boolean) => `Written on ${pr ? 'pull request ' : ''}#${n}. ${pr ? 'A reply on a pull request restarts nothing.' : "It wasn't waiting on you, so nothing restarts."}`,
  notAnItem: "This thread isn't one of my items, so nothing was written. Reply in an item's thread to answer it.",
  unreadable: "I couldn't read which ticket this thread is about, so nothing was written. Please answer on GitHub.",
  approved: (pr: number, waits: string) => `Approved pull request #${pr} as the Project Manager.${waits ? ` ${waits}` : ''}`,
  stale: (pr: number) => `Pull request #${pr} has a newer commit since this was posted, so this Approve doesn't count. The new head gets its own message.`,
  closed: (pr: number) => `Pull request #${pr} is closed, so there is nothing to approve.`,
} as const;

/** The marker on the Project Manager's reply copied onto a ticket (engine.ts, which context readers use: isTrustedComment()). */
export { PM_REPLY_MARK };

/**
 * The Project Manager's reply, written on the ticket as chesamel-records
 * (#1240, through slack-records.ts postRecord), quoting it (decision 14).
 */
export function pmReplyComment(name: string, words: string, restart: boolean): string {
  const text = words.replace(/\r\n/g, '\n').trim();
  const longest = Math.max(0, ...[...text.matchAll(/`+/g)].map((m) => m[0].length));
  const fence = '`'.repeat(Math.max(3, longest + 1));
  return [
    PM_REPLY_MARK,
    `The Project Manager (${ghSafe(name)}) answered in #web-pm. It counts as their own comment (ADR-0016 decision 14, #865)${restart ? ', so this ticket restarts' : ''}. Their words:`,
    '',
    `${fence}text`,
    text,
    fence,
    '',
  ].join('\n');
}

// ---------------------------------------------------------------- Lessons

export interface LessonInBody {
  id: string;
  title: string;
  text: string;
  /** Struck through by a drop (consolidation-rules.ts bodyAfterDrops). */
  dropped: boolean;
  /** #1132: lessonPin() of its title and text, which its Approve records and the `Policy check` compares with its block in the files. */
  pin: string;
}

/**
 * The Lessons of a Lesson pull request, from its body (consolidation-rules.ts
 * prBody: `#### L2: <title>`, then its text, every paragraph up to its
 * `From: ` line), with the role heading above each.
 */
export function lessonsOf(body: string | null | undefined): (LessonInBody & { role: string })[] {
  const out: (LessonInBody & { role: string })[] = [];
  const parts = (body ?? '').replace(/\r\n/g, '\n').split('\n\n');
  let role = '';
  for (let k = 0; k < parts.length; k++) {
    const part = parts[k];
    const h3 = part.match(/^### (.+)$/);
    if (h3) role = h3[1].trim();
    const m = part.match(/^#### (~~)?(L\d+): (.*?)(?:~~ \(dropped\))?$/);
    if (!m) continue;
    const text: string[] = [];
    for (let j = k + 1; j < parts.length && !parts[j].startsWith('From: ') && !parts[j].startsWith('#'); j++) text.push(parts[j]);
    const title = m[3].replace(/ \(Company Knowledge\)$/, '');
    out.push({ id: m[2], title, text: text.join('\n\n'), dropped: !!m[1], role, pin: lessonPin(title, text.join('\n\n')) });
  }
  return out;
}

export type LessonAnswer = 'approve' | 'reject';

/**
 * The marker an answer's record opens with, on the Lesson pull request.
 * consolidation-pr.ts drops a `reject`. #1132: an Approve ends with the pin
 * of the text it approved (`<!-- slack-lesson: <batch> L2 approve <pin> -->`),
 * which the `Policy check` compares with the Lesson in the files; a Reject
 * carries none, so its record still ends ` reject -->` for consolidation.yml.
 */
export const lessonAnswerMark = (batch: string, id: string, answer: LessonAnswer, pin?: string) => `<!-- slack-lesson: ${batch} ${id} ${answer}${answer === 'approve' && pin ? ` ${pin}` : ''} -->`;
const ANSWER_MARK = /^<!-- slack-lesson: (\d{4}-\d{2}-\d{2}(?:-\d+)?) (L\d+) (approve|reject)(?: [0-9a-f]{64})? -->$/;

/** One answer's record: the marker, then what it did, as chesamel-records (#1131, slack-records.ts). */
export function lessonAnswerComment(o: { batch: string; id: string; answer: LessonAnswer; name: string; pin?: string }): string {
  if (o.pin !== undefined && !PIN.test(o.pin)) throw new Error(`bad Lesson pin ${JSON.stringify(o.pin)}`);
  const what = o.answer === 'approve' ? `${o.id} approved in Slack by ${ghSafe(o.name)}.` : `${o.id} rejected in Slack by ${ghSafe(o.name)}, so it is dropped from this pull request.`;
  return `${lessonAnswerMark(o.batch, o.id, o.answer, o.pin)}\n${what} (ADR-0016 decision 15, #865: a press records the answer; once every Lesson has one, the pull request merges by itself, ADR-0018 decision 5, #1048.)`;
}

/**
 * The newest answer to each Lesson of `batch`, from chesamel-records' records
 * on the pull request. #1131: chesamel-bot's never count, whoever calls this
 * (no login to pass, so none can be passed wrongly).
 */
export function lessonAnswers(comments: { user: { login: string } | null; body: string | null }[], batch: string): Map<string, LessonAnswer> {
  const out = new Map<string, LessonAnswer>();
  for (const c of comments) {
    if (c.user?.login !== RECORDS_LOGIN) continue;
    const m = (c.body ?? '').split('\n')[0].match(ANSWER_MARK);
    if (m && m[1] === batch) out.set(m[2], m[3] as LessonAnswer);
  }
  return out;
}

/** The Lessons a record asks to drop (consolidation-pr.ts reads it beside the Project Manager's `Drop L2`). */
export function slackRejects(comments: { user: { login: string } | null; body: string | null }[], batch: string): string[] {
  return [...lessonAnswers(comments, batch)].filter(([, a]) => a === 'reject').map(([id]) => id);
}

export const LESSONS_POSTED_MARK = '<!-- slack-lessons-posted -->';
export const LESSONS_ANSWERED_MARK = '<!-- slack-lessons-answered -->';

/**
 * A Lesson button press (Pre-settled on #865: it records; #1048: the last answer turns on auto-merge):
 * - `reply`: nothing to record (closed, unknown, or already answered so);
 * - `record`: write the answer's record; `done` when every Lesson then has one.
 * A rejected Lesson is already dropped, so it can't be approved again.
 * #1132: an Approve counts only for the text it was posted with: a button
 * with no pin (posted before #1132), or one whose pin isn't the Lesson's in
 * the body now, records nothing and says so.
 */
export function lessonStep(o: {
  answer: LessonAnswer;
  id: string;
  /** The pin the pressed button carried (parseLessonValue). */
  pin?: string;
  pr: { open: boolean; lesson: boolean; batch: string | null; lessons: LessonInBody[] } | null;
  batch: string;
  answers: Map<string, LessonAnswer>;
}): { do: 'reply'; text: string } | { do: 'record'; done: boolean; approved: string[]; rejected: string[] } {
  if (!o.pr || !o.pr.lesson || o.pr.batch !== o.batch) return { do: 'reply', text: LESSON_REPLY.gone };
  if (!o.pr.open) return { do: 'reply', text: LESSON_REPLY.closed };
  const lesson = o.pr.lessons.find((l) => l.id === o.id);
  if (!lesson) return { do: 'reply', text: LESSON_REPLY.unknown(o.id) };
  if (o.answer === 'approve' && !lesson.dropped && o.pin !== lesson.pin) return { do: 'reply', text: LESSON_REPLY.changed(o.id) };
  const before = o.answers.get(o.id) ?? (lesson.dropped ? 'reject' : undefined);
  if (before === o.answer) return { do: 'reply', text: LESSON_REPLY.already(o.id, o.answer) };
  if (before === 'reject') return { do: 'reply', text: LESSON_REPLY.dropped(o.id) };
  const answers = new Map(o.answers);
  answers.set(o.id, o.answer);
  for (const l of o.pr.lessons) if (l.dropped && !answers.has(l.id)) answers.set(l.id, 'reject');
  const ids = o.pr.lessons.map((l) => l.id);
  return {
    do: 'record',
    done: everyLessonAnswered(o.pr.lessons, answers),
    approved: ids.filter((id) => answers.get(id) === 'approve'),
    rejected: ids.filter((id) => answers.get(id) === 'reject'),
  };
}

export const LESSON_REPLY = {
  gone: "That Lesson pull request isn't open any more, so nothing was recorded.",
  closed: 'That Lesson pull request is closed, so nothing was recorded.',
  unknown: (id: string) => `There is no ${id} in that pull request, so nothing was recorded.`,
  already: (id: string, a: LessonAnswer) => `${id} is already ${a === 'approve' ? 'approved' : 'rejected'}.`,
  dropped: (id: string) => `${id} was rejected and dropped already, so it can't be approved now.`,
  changed: (id: string) => `${id} isn't the text this message showed (it was edited since, or this message is older than the check that pins it), so nothing was recorded. Approve the Lesson pull request on GitHub instead, or Reject it here.`,
  approved: (id: string) => `${id} approved.`,
  rejected: (id: string) => `${id} rejected: it is dropped from the Lesson pull request.`,
  done: 'Every Lesson has an answer, so the Lesson pull request merges by itself once its checks are green (ADR-0018).',
} as const;

/**
 * #1048: every Lesson the body lists has an answer: a record from #web-pm, or
 * a drop (struck through, as `Drop L2` typed on GitHub does). None listed is never done.
 */
export function everyLessonAnswered(lessons: LessonInBody[], answers: Map<string, LessonAnswer>): boolean {
  return lessons.length > 0 && lessons.every((l) => l.dropped || answers.has(l.id));
}

/** The one comment when every Lesson has an answer: GitHub stays the record, and it merges by itself (#1048). */
export function lessonsAnsweredComment(o: { pm: string; approved: string[]; rejected: string[] }): string {
  const list = (xs: string[]) => (xs.length ? xs.join(', ') : 'none');
  return `${LESSONS_ANSWERED_MARK}\n@${o.pm}, every Lesson has an answer in #web-pm: approved ${list(o.approved)}; rejected and dropped ${list(o.rejected)}. Your answers count as your approval of the Lessons (ADR-0018 decision 5, #1048), so it merges by itself once every required check is green, a Reject's drop pushed first.`;
}
