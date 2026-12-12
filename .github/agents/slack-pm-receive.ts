// The `slack` job's #web-pm side (#865, ADR-0016 decisions 14 to 16). slack-receive.ts
// sends everything from #web-pm here (webPm()); the rules are in slack-pm.ts.
// No side effects on import, so later tickets can import the registries.
//
// Where later tickets plug in:
// - PM_BUTTONS: one handler per button action id (slack-pm.ts PM_ACTION).
//   #970's Undo, #972's Update and Skip and #1293's Undo on a breaker add theirs here.
// - PM_COMMANDS: a top-level message from the Project Manager, tried in
//   order; the first whose `match` says yes runs. #971's "add @Priya" and
//   "remove @Sam" go here, and #1047's "pause" and "resume".
// - PM_THREAD_COMMANDS: a typed reply in an item's thread, tried before the
//   reply is written to the ticket. #970's typed "undo" goes here, and
//   #1047's "close" (matched on its item's kind too).
// Every handler gets a PmContext and returns one line for the run summary.
// #1131: an Approve's and a Lesson answer's record go through postRecord()
// (slack-records.ts), as chesamel-records, and only its records are read back.
// #1240: so does the Project Manager's reply copied onto a ticket.

import { readFileSync } from 'node:fs';
import { BOT, PROJECT_MANAGER } from './engine.ts';
import { postToSlack, slackForm } from './slack.ts';
import { parsePeople, personOf, type Person } from './slack-intake.ts';
import type { SlackPayload } from './slack-rules.ts';
import {
  LESSON_REPLY,
  LESSONS_ANSWERED_MARK,
  PM_ACTION,
  PM_REPLY,
  everyLessonAnswered,
  lessonAnswerComment,
  lessonAnswers,
  lessonStep,
  lessonsAnsweredComment,
  lessonsOf,
  parseApproveValue,
  parseLessonValue,
  pmItemOf,
  pmReplyComment,
  pmReplyStep,
  pmStep,
  type LessonAnswer,
  type PmItemKind,
} from './slack-pm.ts';
import { batchOf, isLessonPr, type Pull } from './consolidation-rules.ts';
import { webPmApprovalRecord } from './slack-approved.ts';
import { postRecord, pressOf } from './slack-records.ts';
import { approvedOff } from './slack-pm-buttons.ts';
import { turnOnLessonAutoMerge } from './lesson-auto-merge.ts';
import { SKILLS_BUTTONS } from './slack-pm-skills.ts';
import { HttpError, all, api, dispatch, labels, post, repo, type Issue } from './github.ts';
import { PEOPLE_COMMANDS } from './slack-pm-people.ts';
import { UNDO_BUTTONS, UNDO_THREAD_COMMANDS } from './slack-undo-run.ts';
import { AGENT_UNDO_BUTTONS } from './agent-undo-run.ts';
import { CLOSE_THREAD_COMMANDS, PAUSE_COMMANDS } from './slack-pm-close-pause-run.ts';

export interface PmContext {
  p: SlackPayload;
  people: Person[];
  /** The Project Manager who sent it (pmStep checked). */
  person: Person;
  /** The thread to answer in: the item's, or the top-level message's own. */
  here: { channel: string; thread: string };
  /** Replies in that thread. A Slack error is a warning, never a failed run. */
  say(text: string): Promise<void>;
}

/** A thread's item, for PM_THREAD_COMMANDS. */
export type PmItemRef = { kind: PmItemKind; number: number; pr: boolean };

export type PmButton = (ctx: PmContext, value: string) => Promise<string>;
export interface PmCommand<C = PmContext> {
  /** For the run summary. */
  name: string;
  /** `item`: the thread's item, for PM_THREAD_COMMANDS (#1047's "close" matches on two kinds only). */
  match(text: string, item?: PmItemRef): boolean;
  run(ctx: C): Promise<string>;
}

const slackToken = () => process.env.SLACK_BOT_TOKEN ?? '';
const comment = (n: number, body: string) => post(`/issues/${n}/comments`, { body });
const notFound = <T>(e: HttpError): T | null => {
  if (e.status === 404) return null;
  throw e;
};

// ---------------------------------------------------------------- the registries

/** Button action id to its handler (slack-pm.ts PM_ACTION). */
export const PM_BUTTONS: Record<string, PmButton> = {
  [PM_ACTION.approve]: approvePull,
  [PM_ACTION.lessonApprove]: (ctx, value) => lessonPress(ctx, value, 'approve'),
  [PM_ACTION.lessonReject]: (ctx, value) => lessonPress(ctx, value, 'reject'),
  ...SKILLS_BUTTONS, // #972: Update and Skip
  ...UNDO_BUTTONS, // #970
  ...AGENT_UNDO_BUTTONS, // #1293: Undo on a breaker's item
};

/** Top-level messages from the Project Manager. #971: "add @Priya" and "remove @Sam" (slack-pm-people.ts); #1047: "pause" and "resume". */
export const PM_COMMANDS: PmCommand[] = [...PEOPLE_COMMANDS, ...PAUSE_COMMANDS /* #1047 */];

/** Typed replies in an item's thread that are commands, not answers: #970's "undo"; #1047's "close" on a production-red or Consolidation alert. */
export const PM_THREAD_COMMANDS: PmCommand<PmContext & { item: PmItemRef }>[] = [...UNDO_THREAD_COMMANDS /* #970 */, ...CLOSE_THREAD_COMMANDS /* #1047 */];

// ---------------------------------------------------------------- the entry point

/** One message or click from #web-pm; returns what was done, for the run summary. */
export async function webPm(p: SlackPayload): Promise<string> {
  const people = parsePeople(readFileSync('.github/policy/people.json', 'utf8'));
  const step = pmStep(p, people);
  if (step.do === 'ignore') return `#web-pm: recorded only: ${step.why}`;
  const here = { channel: p.slack.channel, thread: p.slack.thread };
  const ctx: PmContext = {
    p,
    people,
    person: personOf(people, p.slack.user)!,
    here,
    say: async (text) => {
      try {
        await postToSlack({ ...here, text }, slackToken());
      } catch (e) {
        console.log(`::warning::#web-pm: couldn't reply in thread ${here.thread}: ${(e as Error).message}`);
      }
    },
  };
  if (step.do === 'button') {
    const handler = PM_BUTTONS[step.id];
    return handler ? handler(ctx, step.value) : `#web-pm: recorded only: no handler for button \`${step.id}\``;
  }
  if (step.do === 'command') {
    const command = PM_COMMANDS.find((c) => c.match(step.text));
    return command ? command.run(ctx) : '#web-pm: recorded only: a top-level message that is no command (#865)';
  }
  return reply(ctx, step.text);
}

/**
 * The thread's first message, as conversations.replies gives it (the bot's
 * `groups:history`, which the relay already needs to see #web-pm), with its
 * metadata. Null when Slack has no such thread.
 */
async function threadParent(channel: string, ts: string): Promise<{ bot_id?: string; metadata?: { event_type?: string; event_payload?: unknown } } | null> {
  const data = await slackForm<{ messages?: { ts?: string; bot_id?: string; metadata?: { event_type?: string; event_payload?: unknown } }[] }>(
    'conversations.replies',
    { channel, ts, limit: '1', include_all_metadata: 'true' },
    slackToken(),
  );
  return data.messages?.find((m) => m.ts === ts) ?? null;
}

/** Decision 14: the Project Manager's reply in an item's thread is written to its ticket, and restarts it as their comment would. */
async function reply(ctx: PmContext, text: string): Promise<string> {
  let parent: Awaited<ReturnType<typeof threadParent>>;
  try {
    parent = await threadParent(ctx.here.channel, ctx.here.thread);
  } catch (e) {
    console.log(`::warning::#web-pm: couldn't read thread ${ctx.here.thread}: ${(e as Error).message}`);
    await ctx.say(PM_REPLY.unreadable);
    return `#web-pm: couldn't read the thread's first message, so nothing was written (${(e as Error).message})`;
  }
  const item = pmItemOf(parent);
  if (!item) {
    // A thread under someone's own post is a conversation, not an answer; under one of the bot's other messages, say so.
    if (parent?.bot_id) await ctx.say(PM_REPLY.notAnItem);
    return '#web-pm: recorded only: a reply in a thread that is no item';
  }
  const command = PM_THREAD_COMMANDS.find((c) => c.match(text, item));
  if (command) return command.run({ ...ctx, item });
  const target = await api<Issue>(`/issues/${item.number}`).catch((e: HttpError) => notFound<Issue>(e));
  if (!target) {
    await ctx.say(PM_REPLY.unreadable);
    return `#web-pm: #${item.number} wasn't found, so nothing was written`;
  }
  const step = pmReplyStep({ item, target: { pr: !!target.pull_request, labels: labels(target) } });
  // #1240: chesamel-records writes it, so the dispatcher's slack-pm-restart can check the press; no token, nothing written or restarted.
  await postRecord(item.number, pmReplyComment(ctx.person.name, text, step.restart), pressOf(ctx.p));
  if (step.restart) await dispatch({ kind: 'slack-pm-restart', ticket: item.number, actor: BOT, message: `#${item.number}: the Project Manager answered in #web-pm (#865)` });
  await ctx.say(step.text);
  return `#web-pm: wrote the Project Manager's reply on #${item.number}${step.restart ? ' and restarted it (slack-pm-restart)' : ''}`;
}

// ---------------------------------------------------------------- Approve on a pull request

/** The `Policy check` again, on main's code (policy.yml by workflow_dispatch, with the job's own token), as slack-receive.ts does after an Approve. */
async function rerunPolicy(pr: number) {
  const token = process.env.JOB_TOKEN ?? '';
  if (!token) return console.log(`::warning::No JOB_TOKEN: the Policy check of #${pr} runs again only on its next event`);
  const res = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/policy.yml/dispatches`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json' },
    body: JSON.stringify({ ref: 'main', inputs: { pr: String(pr) } }),
  });
  if (!res.ok) throw new Error(`policy.yml for #${pr}: ${res.status} ${await res.text()}`);
}

/**
 * Decision 15: Approve on a pull request's item records "Approved in Slack by
 * <first name>" for the head it names (webPmApprovalRecord) and runs the
 * `Policy check` again, which trusts it for every approval wait on that head,
 * the Project Manager's list included since #1046 (ADR-0018 decision 3). A
 * head that moved, or a closed pull request, gets a reply.
 */
async function approvePull(ctx: PmContext, value: string): Promise<string> {
  const v = parseApproveValue(value);
  if (!v) return `#web-pm: recorded only: an Approve with a bad value ${JSON.stringify(value)}`;
  const pull = await api<{ state: string; head: { sha: string } }>(`/pulls/${v.pr}`).catch((e: HttpError) => notFound<{ state: string; head: { sha: string } }>(e));
  if (!pull || pull.state !== 'open') {
    await ctx.say(PM_REPLY.closed(v.pr));
    return `#web-pm: #${v.pr} isn't open, so its Approve was not recorded`;
  }
  if (pull.head.sha !== v.sha) {
    await ctx.say(PM_REPLY.stale(v.pr));
    return `#web-pm: #${v.pr}'s head moved past ${v.sha.slice(0, 7)}, so its Approve was not recorded`;
  }
  // #1131: chesamel-records writes it; the `Policy check` trusts no other login's.
  await postRecord(v.pr, webPmApprovalRecord({ sha: v.sha, name: ctx.person.name }), pressOf(ctx.p));
  // #1219: once recorded, the pressed item loses its Approve ("Approved by <first name>, <time>"); a Slack error is a notice.
  const off = await approvedOff({ channel: ctx.here.channel, ts: ctx.here.thread, number: v.pr, sha: v.sha, name: ctx.person.name, at: new Date(), token: slackToken() });
  // #1046 (ADR-0018 decision 3): the record counts for their list too, so nothing is left for GitHub.
  await rerunPolicy(v.pr);
  await ctx.say(PM_REPLY.approved(v.pr, 'The Policy check runs again.'));
  return `#web-pm: Approved in Slack by ${ctx.person.name} as the Project Manager, pull request #${v.pr} at ${v.sha.slice(0, 7)}; the Policy check runs again; ${off}`;
}

// ---------------------------------------------------------------- Lessons

/**
 * Pre-settled on #865: Approve or Reject on one Lesson is recorded on the
 * Lesson pull request (a Reject's record drops it, consolidation-pr.ts); when
 * every Lesson has an answer, one comment says so. #1048 (ADR-0018 decision
 * 5): that last answer also turns on auto-merge and runs the `Policy check`
 * again, which counts the answers as the Project Manager's approval.
 */
async function lessonPress(ctx: PmContext, value: string, answer: LessonAnswer): Promise<string> {
  const v = parseLessonValue(value);
  if (!v) return `#web-pm: recorded only: a Lesson button with a bad value ${JSON.stringify(value)}`;
  type LessonPull = Pull & { state: string; body: string | null };
  const pull = await api<LessonPull>(`/pulls/${v.pr}`).catch((e: HttpError) => notFound<LessonPull>(e));
  const comments = pull ? await all<{ user: { login: string } | null; body: string | null }>(`/issues/${v.pr}/comments`, 1000) : [];
  const step = lessonStep({
    answer,
    id: v.id,
    batch: v.batch,
    answers: lessonAnswers(comments, v.batch),
    pr: pull ? { open: pull.state === 'open', lesson: isLessonPr(pull), batch: batchOf(pull.body), lessons: lessonsOf(pull.body) } : null,
  });
  if (step.do === 'reply') {
    await ctx.say(step.text);
    return `#web-pm: ${v.id} on #${v.pr}: nothing recorded (${step.text})`;
  }
  await postRecord(v.pr, lessonAnswerComment({ batch: v.batch, id: v.id, answer, name: ctx.person.name }), pressOf(ctx.p));
  await ctx.say(answer === 'approve' ? LESSON_REPLY.approved(v.id) : LESSON_REPLY.rejected(v.id));
  // Read again after this record, so a press on another Lesson at the same moment is counted too.
  const now = await all<{ user: { login: string } | null; body: string | null }>(`/issues/${v.pr}/comments`, 1000);
  const answers = lessonAnswers(now, v.batch);
  const lessons = lessonsOf(pull!.body);
  for (const l of lessons) if (l.dropped && !answers.has(l.id)) answers.set(l.id, 'reject');
  const done = everyLessonAnswered(lessons, answers);
  const told = now.some((c) => c.user?.login === BOT && (c.body ?? '').startsWith(LESSONS_ANSWERED_MARK));
  if (done && !told) {
    const ids = lessons.map((l) => l.id);
    await comment(v.pr, lessonsAnsweredComment({ pm: PROJECT_MANAGER, approved: ids.filter((id) => answers.get(id) === 'approve'), rejected: ids.filter((id) => answers.get(id) === 'reject') }));
    await ctx.say(LESSON_REPLY.done);
  }
  // #1048 (ADR-0018 decision 5): the last answer turns on auto-merge and runs the Policy check again,
  // which counts the answers as the Project Manager's approval once only approved Lessons are left.
  const merge = done ? `; ${await turnOnLessonAutoMerge(v.pr)}` : '';
  if (done) await rerunPolicy(v.pr);
  return `#web-pm: ${v.id} ${answer === 'approve' ? 'approved' : 'rejected'} in Slack on Lesson pull request #${v.pr}${done ? '; every Lesson has an answer' : ''}${merge}`;
}
