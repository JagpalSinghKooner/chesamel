// The apply job of .github/workflows/role-coordinator.yml (#79, Q60). The only
// Coordinator job holding Issues write. It never runs the model's output: it
// reads it as data, validates it (coordinator-rules.ts), and then:
//
// - ask: `needs-info` on the request and the question, @mentioning the
//   Project Manager, whose answer restarts it. The comment opens with its
//   audience (#176, audience.ts);
// - split: one issue per Role ticket, each a sub-issue of the request with its
//   blockers (and the request's own open blockers, decision 40), then
//   `ready-for-agent` on every child last, so none starts before its
//   blockers are linked;
// - match: the result on the request, @mentioning the Project Manager;
// - mismatch: reopens the request and opens the send-back tickets the same
//   way, each with `Sent back: #<n>` (#25 Q2), or at the cap adds
//   `needs-human` (Q63).
// - split or mismatch with `related` (#158): one comment on each open related
//   issue saying what the request covers, never a label, edit or blocker;
//   a closed or missing one is named in the request's comment instead.
// - intake (#920): a Slack request's judgement, posted to Slack (`intake()` below),
//   then (#921) a clarifying question or the Request Summary (`nextStep()`).
// - split of a confirmed Slack request (#922, `slackSplit()`): the Role tickets
//   with the Request Summary, words, channel and attachments, the gate (start
//   now, or wait for the Project Manager's go-ahead) and one thread reply.
//   #964: other open Slack requests it overlaps are combined into it or built
//   first (`resolveOverlaps()`), or a contradiction goes to the Project Manager.
//
// #322: a run that ended on the Claude usage limit waits for the reset and
// runs again (usage-limit-github.ts) instead of `needs-human`.
// A cap hit, a failed run or output that doesn't validate adds `needs-human`.
// So does (#171) a `blocked` answer, the Coordinator saying it couldn't do a
// Required step of mode `check` (Q3), and a Required step's command the run
// was refused and never ran afterwards, whatever the answer (Q2): a check
// that couldn't look at the Preview never passes. Only in mode `check`: a
// split has no Required steps, so a refused command there stops nothing (#266).
// No slot to free: a Coordinator run never takes one (Q61).

import { existsSync, readFileSync } from 'node:fs';
import { AWAITING_PM, BOT, IN_PROGRESS, NEEDS_HUMAN, NEEDS_INFO, PROJECT_MANAGER, READY, SLACK_REQUEST, SLACK_REQUEST_AUTHOR, whichCap } from './engine.ts';
import { copyFiles, permalinkOf, postToSlack } from './slack.ts';
import { recordButtons, takeButtonsOff } from './slack-buttons.ts';
import { channelById, filesFailedText, intakePlan, movedText, parseChannels, parsePeople, parseRequest, personOf, requestBody, roundPlan, whyText, type Channel, type IntakeAnswer, type IntakePlan, type RequestRecord } from './slack-intake.ts';
// #927: steps already done on a Slack request, so a re-run never does them twice.
import { readSteps, withSteps, type LateStep, type LateSteps, type MoveStep, type MoveSteps } from './apply-steps.ts';
import { waitStarts } from './slack-remind.ts';
import { REPLY, ROUNDS_CAP, additionText, carried, ghSafe, parseState, roundComment, roundMessage, slackSafe, summaryMessage, withState, type IntakeState } from './slack-summary.ts';
import { and, attachmentsOf, gateOf, goAheadComment, lateOpenedText, latePlan, openedText, rewrittenComment, slackChildHead, stricter } from './slack-split.ts';
import { changeMark } from './slack-approved.ts';
import { URGENT_MARK, URGENT_PRIORITY, pmChannel, pmSlackId, urgentEarlyPing, urgentOpenedNote, urgentPing, type Urgent } from './slack-urgent.ts';
import { combinedState, overlapIneligible, overlapLines, overlapOtherText, overlapPlan, overlapRequestComment, overlapRequestMark, overlapSelfText, type Overlap, type OtherRequest } from './slack-overlap.ts';
import { TOP_LINE } from './audience.ts';
import { decode, render } from './run-summary.ts';
import { blockedAnswerText, blockedReason } from './required-steps.ts';
import {
  CHANGE_REQUEST,
  COORDINATOR_TIMEOUT_MINUTES,
  MARK,
  MAX_SEND_BACKS,
  childBody,
  inOrder,
  overlapComment,
  overlapMark,
  parseOutput,
  quietAllMentions,
  quietMentions,
  relatedLines,
  relatedSkip,
  sendBackAllowed,
  type Mode,
  type NewTicket,
  type Related,
} from './coordinator-rules.ts';
import { askHead } from './audience-github.ts';
import { waitForApiLimit, waitForLimit, waitsSoFar } from './usage-limit-github.ts';
import { MODEL_JOBS } from './usage-limit.ts';
import { HttpError, all, api, labels, post, removeLabel, type Issue } from './github.ts';

const env = (k: string) => process.env[k] ?? '';
const ticket = Number(env('TICKET'));
const mode = env('MODE') as Mode;
const run = env('RUN_URL');
if (!ticket || !['split', 'check', 'intake'].includes(mode)) throw new Error('TICKET and MODE (split, check or intake) are required');

type Full = Issue & { id: number };
const comment = (n: number, body: string) => post(`/issues/${n}/comments`, { body });

// #156: why the run ended, quoted in a stop comment.
const summary = render(decode(process.env.SUMMARY));
// #171 Q2: Required steps the run was refused and never did.
const blocked = decode(process.env.SUMMARY)?.blocked ?? [];

async function stop(why: string) {
  await post(`/issues/${ticket}/labels`, { labels: [NEEDS_HUMAN] });
  await comment(
    ticket,
    `${MARK.stopped}\n@${PROJECT_MANAGER}, the Coordinator's ${mode} run on #${ticket} stopped: ${why}\n\n${summary ? `${summary}\n\n` : ''}Run: ${run}\n\nTake \`${NEEDS_HUMAN}\` off, or comment here, to run it again.`,
  );
  console.log(`#${ticket} stopped: ${why}`);
}

/**
 * Creates the tickets, links each as a sub-issue with its blockers, then labels them all ready.
 * #922: a Slack request's tickets get `slackHead` in place of the parent's words, and
 * `waitFor` (Q5 on #18) asks the Project Manager "Go ahead?" on each with `needs-info`,
 * before `ready-for-agent`, so none starts before its go-ahead.
 */
async function open(
  parent: Full,
  tickets: NewTicket[],
  slack: { head: string; waitFor: ((n: number) => string) | null; blockers?: Full[]; priority?: string; onOpened?: (n: number) => Promise<void> } | null = null,
) {
  const words = { number: parent.number, author: parent.user?.login ?? '', body: parent.body ?? '', changeRequest: labels(parent).includes(CHANGE_REQUEST) };
  // #924: a late change's tickets are also blocked by the request's tickets being built.
  const parentBlockers = [...(await all<Full>(`/issues/${parent.number}/dependencies/blocked_by`, 200)).filter((b) => b.state === 'open'), ...(slack?.blockers ?? [])];
  const made = new Map<string, Full>();
  for (const t of inOrder(tickets)) {
    // #951: a Slack ticket's first line is its change kind, which the `Policy check` reads (Q2 on #19).
    const kind = slack && t.change ? `${changeMark(t.change)}\n` : '';
    const body = slack ? `${kind}${slack.head}\n${quietMentions(t.body.trim())}\n` : childBody(words, t);
    const child = await post<Full>('/issues', { title: quietMentions(t.title), body, labels: [`role:${t.role}`, ...(slack?.priority ? [slack.priority] : [])] });
    // #947: a late split keeps each ticket as it is made, so a re-run finds one half opened.
    await slack?.onOpened?.(child.number);
    made.set(t.key, child);
    await post(`/issues/${parent.number}/sub_issues`, { sub_issue_id: child.id });
    for (const b of [...t.blockedBy.map((k) => made.get(k)!), ...parentBlockers]) {
      await post(`/issues/${child.number}/dependencies/blocked_by`, { issue_id: b.id });
    }
    console.log(`Opened #${child.number} (role:${t.role})`);
  }
  // #922, Q5 on #18: the question first, then `needs-info`, so status.yml's progress reply sees the go-ahead's marker.
  if (slack?.waitFor) {
    for (const child of made.values()) {
      await comment(child.number, slack.waitFor(child.number));
      await post(`/issues/${child.number}/labels`, { labels: [NEEDS_INFO] });
    }
  }
  // Last, so the dispatcher never sees a child before its blockers exist.
  for (const child of made.values()) await post(`/issues/${child.number}/labels`, { labels: [READY] });
  const lines = inOrder(tickets).map((t) => {
    const c = made.get(t.key)!;
    const by = [...t.blockedBy.map((k) => `#${made.get(k)!.number}`), ...parentBlockers.map((b) => `#${b.number}`)];
    return `- #${c.number} \`role:${t.role}\`${t.sentBack ? `, sent back from #${t.sentBack}` : ''}${by.length ? `, blocked by ${by.join(', ')}` : ''}`;
  });
  return { lines, opened: inOrder(tickets).map((t) => made.get(t.key)!.number), ids: [...made.values()].map((c) => c.id) };
}

/**
 * #158: tells each open related ticket what the request covers, with one
 * comment and nothing else. #1177: only an open sub-issue of this request
 * opened in an earlier round (`children`, read before this run opened any);
 * anything else (this run's tickets, the request, a ticket outside it, a
 * closed or missing one) is skipped and named in the request's comment. A
 * marker keeps a re-run from posting the same comment twice.
 */
async function tellRelated(related: Related[], children: number[], opened: number[]) {
  const told: number[] = [];
  const skipped: { ticket: number; why: string }[] = [];
  for (const r of related) {
    let issue: Full | null = null;
    try {
      issue = await api<Full>(`/issues/${r.ticket}`);
    } catch (e) {
      if (!(e instanceof HttpError) || ![404, 410].includes(e.status)) throw e;
    }
    const why = relatedSkip(issue, ticket, children, opened);
    if (why) {
      skipped.push({ ticket: r.ticket, why });
      continue;
    }
    const mark = overlapMark(ticket, opened);
    const posted = (await all<{ user: { login: string } | null; body: string }>(`/issues/${r.ticket}/comments`, 1000)).some(
      (c) => c.user?.login === 'chesamel-bot[bot]' && c.body.includes(mark),
    );
    if (!posted) await comment(r.ticket, overlapComment(ticket, opened, r.note));
    told.push(r.ticket);
    console.log(`#${r.ticket}: ${posted ? 'already told' : 'told'} of the overlap with #${ticket}`);
  }
  return relatedLines(told, skipped);
}

/** #964: the answer's overlaps with other Slack requests (slack-overlap.ts). */
let slackOverlaps: Overlap[] = [];
/** #965: the answer's urgent breakage (slack-urgent.ts), or null. */
let slackUrgent: Urgent | null = null;

async function main() {
  const parent = await api<Full>(`/issues/${ticket}`);
  const capHit = whichCap(env('CAP'), env('RESULT'), Number(env('MINUTES') || 0), COORDINATOR_TIMEOUT_MINUTES);
  if (env('WAIT') === 'failure') return stop("`main`'s `Cloudflare Pages` deploy wasn't green in time, so the Preview couldn't be checked.");
  // #322: the usage limit next, whatever else the run's result says.
  const limit = await waitForLimit({ finalMessage: decode(process.env.SUMMARY)?.finalMessage, waits: waitsSoFar(env('WAITS')), workflow: 'role-coordinator.yml', subject: ticket, mode, who: `The Coordinator's ${mode} run on #${ticket}`, commentOn: [ticket], run });
  if (limit.do === 'wait') return;
  if (limit.do === 'escalate') return stop(limit.why);
  // #739: a time cap that cut off github.ts's wait for GitHub's API reset waits as the API limit.
  if (capHit === 'time') {
    const apiLimit = await waitForApiLimit({ waits: waitsSoFar(env('WAITS')), workflow: 'role-coordinator.yml', subject: ticket, mode, who: `The Coordinator's ${mode} run on #${ticket}`, commentOn: [ticket], run, workJob: MODEL_JOBS.coordinator, timeCap: true });
    if (apiLimit.do === 'wait') return;
    if (apiLimit.do === 'escalate') return stop(apiLimit.why);
  }
  if (capHit) return stop(capHit === 'turns' ? 'it hit the turn cap (80, Q62).' : `it hit the time cap (${COORDINATOR_TIMEOUT_MINUTES} minutes, Q62).`);
  // #569: a work job that failed on GitHub's API limit waits as a builder's does (#435).
  if (env('RESULT') === 'failure') {
    const apiLimit = await waitForApiLimit({ waits: waitsSoFar(env('WAITS')), workflow: 'role-coordinator.yml', subject: ticket, mode, who: `The Coordinator's ${mode} run on #${ticket}`, commentOn: [ticket], run, workJob: MODEL_JOBS.coordinator });
    if (apiLimit.do === 'wait') return;
    if (apiLimit.do === 'escalate') return stop(apiLimit.why);
  }
  if (env('RESULT') !== 'success') return stop('it failed before it answered.');
  // #266: Required steps belong to mode `check` only (#171 Q1), so a refused
  // Preview command in a split run (which never needed one) stops nothing.
  if (blocked.length && mode === 'check') return stop(blockedReason(blocked));
  if (blocked.length) console.log(`#${ticket}: mode split has no Required steps, so the refused ${blocked.map((b) => `"${b.step}"`).join(', ')} doesn't stop it (#266)`);
  const file = env('OUTPUT_FILE');
  if (!file || !existsSync(file)) return stop('it gave no answer.');

  const children = await all<Full>(`/issues/${ticket}/sub_issues`, 100);
  // #922: a confirmed Slack request's split names each ticket's change kind.
  const slack = mode === 'split' && parent.user?.login === SLACK_REQUEST_AUTHOR && labels(parent).includes(SLACK_REQUEST);
  // #924: an intake judging a later reply says whether it is an addition.
  const judging = mode === 'intake' && parent.user?.login === SLACK_REQUEST_AUTHOR && !!parseState(parent.body)?.judge;
  const parsed = parseOutput(readFileSync(file, 'utf8'), mode, children.map((c) => c.number), { slack, judging });
  if (!parsed.ok) return stop(`its answer didn't validate:\n\n${parsed.problems.map((p) => `- ${p}`).join('\n')}`);
  const { action, summary, tickets, related, audience } = parsed.output;
  // #964: the overlaps, read by slackSplit() and the ask.
  slackOverlaps = parsed.output.overlaps ?? [];
  // #965: an urgent breakage, read by slackSplit().
  slackUrgent = parsed.output.urgent ?? null;
  const text = quietMentions(summary.trim());

  // #171 Q3: never a match without having looked.
  // The model's words can't forge a marker (a counted mismatch) or @mention anyone.
  const safe = (t: string) => quietAllMentions(t).replace(/<!--/g, '&lt;!--');
  if (action === 'blocked') return stop(`${safe(blockedAnswerText(parsed.output.blocked!))}\n\n${safe(summary.trim())}`);

  // #920: the model's words can't forge a marker here either.
  if (action === 'intake') return intake(parent, parsed.output.intake!, safe(summary.trim()), children);

  if (action === 'ask') {
    // #176: the comment opens with its audience; on a GitHub Change Request the Project Manager answers both.
    const { head } = await askHead(ticket, audience, summary.trim());
    await post(`/issues/${ticket}/labels`, { labels: [NEEDS_INFO] });
    await comment(ticket, `${MARK.ask}\n${head}\n\n@${PROJECT_MANAGER}, a question before this request is split:\n\n${text}\n\nAnswer here from your own account; that restarts the Coordinator.`);
    // #922: a Slack request's thread is told it waits (decision 14: the Project Manager's question is on GitHub until #865).
    // #964 (decision 35): a contradiction with another request; its thread is told too, then this one's names the area.
    const contradicts = slack && slackOverlaps.length ? await tellContradictions(slackOverlaps) : [];
    if (slack) await tellThread(parent, contradicts.length ? overlapSelfText('contradiction', and(contradicts.map((o) => o.area))) : REPLY.pmQuestion);
    return console.log(`#${ticket}: asked`);
  }

  const childNumbers = children.map((c) => c.number);
  if (action === 'split') {
    // #924: a confirmed late change splits again, rewriting the request's Role tickets or adding to them.
    const late = slack && !!parseState(parent.body)?.late;
    if (children.length && !late) return console.log(`#${ticket} already has sub-issues: not split again`);
    if (slack) return slackSplit(parent, tickets, related ?? [], text);
    const { lines, opened } = await open(parent, tickets);
    const overlaps = await tellRelated(related ?? [], childNumbers, opened);
    await comment(ticket, `${MARK.split}\nSplit into ${tickets.length} Role ticket${tickets.length > 1 ? 's' : ''}:\n\n${[...lines, ...overlaps].join('\n')}\n\n${text}`);
    return console.log(`#${ticket}: split`);
  }

  // The whole-request check (decision 35).
  const bot = (await all<{ user: { login: string } | null; body: string }>(`/issues/${ticket}/comments`, 1000)).filter((c) => c.user?.login === 'chesamel-bot[bot]').map((c) => c.body);
  if (action === 'match') {
    await comment(ticket, `${MARK.match}\n@${PROJECT_MANAGER}, the whole-request check on the Preview matches the request.\n\n${text}`);
    return console.log(`#${ticket}: match`);
  }
  if (!sendBackAllowed(bot)) {
    await post(`/issues/${ticket}/labels`, { labels: [NEEDS_HUMAN] });
    await comment(
      ticket,
      `${MARK.mismatchCap}\n@${PROJECT_MANAGER}, the whole-request check still doesn't match after ${MAX_SEND_BACKS} send-backs, so nothing more is sent back (Q63).\n\n${text}\n\nRun: ${run}\n\nTake \`${NEEDS_HUMAN}\` off, or comment here, to check it once more; a mismatch then sends work back one more time.`,
    );
    return console.log(`#${ticket}: mismatch at the cap`);
  }
  if (parent.state !== 'open') await post(`/issues/${ticket}`, { state: 'open' }, 'PATCH');
  const { lines, opened } = await open(parent, tickets);
  const overlaps = await tellRelated(related ?? [], childNumbers, opened);
  await comment(
    ticket,
    `${MARK.mismatch}\n@${PROJECT_MANAGER}, the whole-request check doesn't match the request yet, so work goes back as new Role tickets:\n\n${[...lines, ...overlaps].join('\n')}\n\n${text}`,
  );
  console.log(`#${ticket}: mismatch, sent back`);
}

/**
 * #920 (ADR-0016 decisions 8, 9 and 11): the Coordinator's judgement of a
 * Slack request, applied with SLACK_BOT_TOKEN (slack.ts), as intakePlan() in
 * slack-intake.ts plans it:
 * - not a request: the one reply in its thread, then the issue closes as not planned;
 * - a request already in its strictest part's channel: the Coordinator's
 *   plain why in its thread;
 * - anywhere else: reposted in that channel (first name, words quoted,
 *   attachments copied into the repost's thread, then the plain why there),
 *   the old thread linked to it ("Moved to …, carry on there", word for word),
 *   and the record's marker moved to the new thread, keeping where it was first posted.
 * #921: then, in the request's thread, the next step (`nextStep()`): a
 * clarifying question or the Request Summary with its three buttons. A later
 * run (the Requester answered, or pressed Add something) posts only the
 * next step: the request was already taken in.
 * A refused Slack or GitHub call stops the run with needs-human, naming the error.
 */
async function intake(issue: Full, answer: IntakeAnswer, text: string, children: Full[]) {
  // #1247: only chesamel-records opens a request; one chesamel-bot opened is never taken in.
  const record = issue.user?.login === SLACK_REQUEST_AUTHOR ? parseRequest(issue.body) : null;
  if (!record) return stop(`#${ticket} isn't a \`${SLACK_REQUEST}\` record written by ${SLACK_REQUEST_AUTHOR}.`);
  if (issue.state !== 'open') return console.log(`#${ticket} is closed: nothing to take in`);
  const channels = parseChannels(readFileSync('.github/policy/channels.json', 'utf8'));
  const token = env('SLACK_BOT_TOKEN');
  const name = (id: string) => channelById(channels, id)?.name ?? id;
  const state = parseState(issue.body);
  // #965, the Project Manager (8 Dec 2026): "ping at once", the first time it is judged urgent
  // (a later reply only when it adds to the request, never one judged unrelated or no change).
  if (slackUrgent && answer.request && (!state?.judge || answer.addition === 'addition')) await pingUrgent(record, name(record.channel), slackUrgent, null);
  try {
    // #924: a later reply in the thread, judged. Each next step is awaited inside the try, so a refused call stops with needs-human (#927).
    if (state?.judge && state.stage !== 'cancelled' && state.stage !== 'expired') return await judgeReply(issue, record, state, answer, text, name(record.channel), children);
    if (state) {
      if (state.stage === 'confirmed' || state.stage === 'cancelled' || state.stage === 'expired') return console.log(`#${ticket} is ${state.stage}: nothing posted`);
      if (!answer.request) return stop(`its answer says #${ticket} isn't a request, but it was already taken in, so nothing was posted (#921).`);
      return await nextStep(issue, issue.body ?? '', record, state, answer, text, name(record.channel));
    }
    // #927: a move that stopped halfway carries on from its marker, never reposting the request.
    const steps = readSteps(issue.body);
    if (steps.unreadable) return stop(`its apply-steps marker on #${ticket} doesn't read, so nothing was posted, in case it was already reposted (#927). Fix or remove the marker's first line, then run it again.`);
    if (steps.move) {
      if (!steps.move.done.includes('repost'))
        return stop(`an earlier run was reposting #${ticket} in another channel and stopped before it noted the new thread, so nothing was posted, in case it was reposted (#927). Check the channels, then fix the request by hand.`);
      if (!answer.request) return stop(`its answer says #${ticket} isn't a request, but it was already reposted in #${name(record.channel)}, so nothing more was posted (#927).`);
      if (!answer.why?.trim()) return stop(`its answer gives no why for #${ticket}, which was already reposted in #${name(record.channel)}, so nothing more was posted (#927).`);
      const to = channelById(channels, record.channel)!;
      const resume = { do: 'move' as const, from: channelById(channels, record.first.channel), to, repost: { channel: to.id, text: '' }, files: record.files, why: whyText(answer.why), oldThread: record.first };
      return await moveRequest(issue, record, resume, answer, text, answer.channels.map((c) => `#${c}`).join(', '), channels);
    }
    const plan = intakePlan(record, answer, channels);
    const parts = answer.channels.map((c) => `#${c}`).join(', ');
    if (plan.do === 'close') {
      await postToSlack(plan.reply, token);
      await comment(ticket, `${MARK.notRequest}\nNot a request for a change to the website, so nothing started: "${plan.reply.text}" was posted in its thread in #${name(record.channel)} (ADR-0016 decision 11).\n\n${text}`);
      await post(`/issues/${ticket}`, { state: 'closed', state_reason: plan.stateReason }, 'PATCH');
      return console.log(`#${ticket}: not a request, closed as not planned`);
    }
    if (plan.do === 'take') {
      await postToSlack(plan.reply, token);
      await comment(ticket, `${MARK.taken}\nTaken in, in #${plan.to.name} (its parts: ${parts}; ADR-0016 decision 9). Its thread was told: "${quietAllMentions(plan.reply.text)}"\n\n${text}`);
      console.log(`#${ticket}: taken in, in #${plan.to.name}`);
      return await nextStep(issue, issue.body ?? '', record, null, answer, text, plan.to.name);
    }
    return await moveRequest(issue, record, plan, answer, text, parts, channels);
  } catch (e) {
    return stop(`applying the intake failed (a Slack or GitHub call): ${quietAllMentions(e instanceof Error ? e.message : String(e))}`);
  }
}

/**
 * #920's move, safe to run again (#927): each step is kept in the request's
 * apply-steps marker as it is done, and a run that stopped halfway carries on
 * from there. The repost first, with the record moved to the new thread at
 * once, so a re-run (handed the moved record and `plan` rebuilt from it) never
 * reposts; then the attachments, the why in the new thread, the old thread's
 * "Moved to …" and the moved comment, each once.
 */
async function moveRequest(issue: Full, record: RequestRecord, plan: Extract<IntakePlan, { do: 'move' }>, answer: IntakeAnswer, text: string, parts: string, channels: Channel[]) {
  const token = env('SLACK_BOT_TOKEN');
  const name = (id: string) => channelById(channels, id)?.name ?? id;
  const steps = readSteps(issue.body);
  const move: MoveSteps = steps.move ?? { done: [] };
  let body = issue.body ?? '';
  let moved = record;
  const done = (s: MoveStep) => move.done.includes(s);
  const save = async (s: MoveStep) => {
    move.done.push(s);
    body = withSteps(body, { ...steps, move });
    await post(`/issues/${ticket}`, { body }, 'PATCH');
  };
  if (!done('repost')) {
    // Noted first: a run that stops between the post and noting its thread stops a re-run for a person, never a second repost.
    await save('reposting');
    const posted = await postToSlack(plan.repost, token);
    moved = { ...record, channel: plan.to.id, thread: posted };
    body = requestBody(moved, channels);
    await save('repost');
  }
  const ts = moved.thread;
  const there = { channel: plan.to.id, thread: ts };
  if (plan.files.length && !done('files')) {
    move.copy = await copyFiles(plan.files, there, token);
    await save('files');
  }
  const copy = move.copy ?? { copied: [], failed: [] };
  if (copy.failed.length && !done('ask-files')) {
    await postToSlack({ ...there, text: filesFailedText(copy.failed.length) }, token);
    await save('ask-files');
  }
  // Decision 8: the new thread says why the request moved, in plain words.
  if (!done('why')) {
    await postToSlack({ channel: plan.to.id, thread: ts, text: plan.why }, token);
    await save('why');
  }
  if (!done('old')) {
    await postToSlack({ ...plan.oldThread, text: movedText(plan.to.name, await permalinkOf(plan.to.id, ts, token)) }, token);
    await save('old');
  }
  const from = name(plan.oldThread.channel);
  if (!done('comment')) {
    const failed = copy.failed.map((f) => `- \`${f.file}\`: ${quietAllMentions(f.why)}`);
    await comment(
      ticket,
      `${MARK.moved}\nMoved from #${from} to #${plan.to.name} (its parts: ${parts}; ADR-0016 decisions 8 and 9): reposted there, and the old thread links to it. The conversation carries on only in the new thread, which was told why: "${quietAllMentions(plan.why)}".${record.files.length ? `\n\nAttachments: ${copy.copied.length} of ${record.files.length} copied.${failed.length ? ` Not copied, so the new thread asks for them again:\n\n${failed.join('\n')}` : ''}` : ''}\n\n${text}`,
    );
    await save('comment');
  }
  console.log(`#${ticket}: moved from #${from} to #${plan.to.name}`);
  return nextStep(issue, body, moved, null, answer, text, plan.to.name);
}

/**
 * #921 (decisions 14 and 19 to 21): the request's next step, in its thread.
 * The issue's state section is written first, so a click on the new
 * summary's buttons never finds an older state.
 * - #961 (decision 27): a round of 1 to 3 numbered questions, each with its
 *   recommended answer, for the Requester: posted in the thread, `needs-info`
 *   on the issue; their reply there restarts the Coordinator (Q2 on #18);
 * - a round for the Project Manager (or a Requester round not in plain
 *   words, or the 5th round, Q37: slack-intake.ts roundPlan): on the issue
 *   with `needs-info`, @mentioning them, until #865 (Q35); the thread is told
 *   it waits for them;
 * - a Request Summary: "Here's what I'll do:", its lines, "Is that everything
 *   before I start?" and That's everything, start, Add something and Cancel
 *   request (#961), numbered one more than the last; kept on the issue beside
 *   the original words. No Role ticket opens until it is confirmed.
 * Either way the answers settled so far (#961, decision 29) are kept in the
 * state, so the `## Request Summary` and each Role ticket carry them.
 */
async function nextStep(issue: Full, body: string, record: RequestRecord, state: IntakeState | null, answer: IntakeAnswer, text: string, channel: string, addedBy: string | null = null) {
  const token = env('SLACK_BOT_TOKEN');
  const here = { channel: record.channel, thread: record.thread };
  const n = state?.n ?? 0;
  // #924: a late change's question keeps the confirmed summary as the current one.
  const items = state?.items ?? [];
  // #961 (decision 29): the answers settled so far, the answer's list or, when it gives none, the state's.
  const settled = answer.settled ?? state?.settled ?? [];
  const kept = { ...carried(state), settled: settled.length ? settled : undefined };
  if (answer.round) {
    // #961 (Q37): the rounds asked so far; the 5th goes to the Project Manager.
    const asked = state?.rounds ?? 0;
    const plan = roundPlan(answer.round, asked);
    const round = asked + 1;
    const qs = answer.round.questions;
    await post(`/issues/${ticket}`, { body: withState(body, { stage: plan.audience === 'requester' ? 'question' : 'pm-question', n, items, ...kept, rounds: round, ...(plan.audience === 'requester' ? waitStarts() : {}) }) }, 'PATCH');
    await post(`/issues/${ticket}/labels`, { labels: [NEEDS_INFO] });
    // #932: questions replace a waiting summary, so its buttons come off.
    await takeButtonsOff({ channel: record.channel, issue: ticket, state, token });
    if (plan.audience === 'requester') {
      await postToSlack({ ...here, text: roundMessage(qs) }, token);
      await comment(
        ticket,
        `${MARK.slackQuestion}\n**Questions for the Requester, asked in Slack** (#921, #961)\n\nAsked in the request's thread in #${channel}. ${roundComment(qs, round)}\n\nTheir reply there is copied here and restarts the Coordinator (Q2 on #18).\n\n${text}`,
      );
      return console.log(`#${ticket}: asked the Requester round ${round} (${qs.length} question${qs.length > 1 ? 's' : ''}) in #${channel}`);
    }
    // The thread hears about the cap once, when it is reached; later rounds already wait for the Project Manager.
    await postToSlack({ ...here, text: plan.capped && asked === ROUNDS_CAP ? REPLY.capped : REPLY.pmQuestion }, token);
    const head = plan.why ? `${TOP_LINE['project-manager']}\n\n_Sent to the Project Manager: ${plan.why}._` : TOP_LINE['project-manager'];
    await comment(
      ticket,
      `${MARK.slackQuestion}\n${head}\n\n@${PROJECT_MANAGER}, ${plan.capped ? `this Slack request is still not clear after ${ROUNDS_CAP} rounds of questions, so it comes to you (#961)` : "questions before this Slack request's Request Summary"}. ${quietMentions(roundComment(qs, round))}\n\nAnswer here from your own account (\"yes\" takes the recommendations); that restarts the Coordinator. Its thread in #${channel} was told it waits for you.\n\n${text}`,
    );
    return console.log(`#${ticket}: asked the Project Manager round ${round}${plan.capped ? ' (the cap, Q37)' : ''}`);
  }
  const m = n + 1;
  const summaryItems = answer.requestSummary!;
  // #923: `at` starts the summary's 24-hour reminder and 5-day close (slack-remind.ts); who has posted carries over.
  const next: IntakeState = { stage: 'summary', n: m, items: summaryItems, at: new Date().toISOString(), ...kept };
  await post(`/issues/${ticket}`, { body: withState(body, next) }, 'PATCH');
  if (labels(issue).includes(NEEDS_INFO)) await removeLabel(ticket, NEEDS_INFO);
  // #932: the summary it replaces loses its buttons.
  await takeButtonsOff({ channel: record.channel, issue: ticket, state, token });
  // #924 (decision 25): someone else's addition, for the Requester (or a stand-in) to confirm.
  if (addedBy) await postToSlack({ ...here, text: additionText(addedBy, record.name) }, token);
  const posted = await postToSlack({ ...here, ...summaryMessage(ticket, m, summaryItems) }, token);
  // #932: where its buttons are, so they come off once it is replaced, confirmed or cancelled.
  if (posted) await recordButtons({ channel: record.channel, issue: ticket, n: m, items: summaryItems, post: { ts: posted }, token, gh: { api, post } });
  const late = state?.late ? ` It is a late change (#924): once confirmed, the request's Role tickets are rewritten if none has started, else it becomes new tickets in the same request.` : '';
  const by = addedBy ? ` It takes in ${ghSafe(addedBy)}'s addition, for ${ghSafe(record.name)} to confirm (ADR-0016 decision 25).` : '';
  await comment(
    ticket,
    `${MARK.summary}\nRequest Summary ${m} posted in its thread in #${channel}, then "Is that everything before I start?" with That's everything, start, Add something and Cancel request (ADR-0016 decisions 19 to 21 and 28, #961). It is kept in this issue's body; no Role ticket opens until That's everything, start is pressed.${late}${by}\n\n${text}`,
  );
  console.log(`#${ticket}: Request Summary ${m} posted`);
}

/**
 * #924 (decisions 23 to 25): a later reply in the request's thread, judged
 * (the state's `judge` names who wrote it; the intake clears it):
 * - `addition`: the next step as for any intake, a question or a revised
 *   Request Summary listing every change. On a confirmed request with Role
 *   tickets it is a late change (`late`, with the summary confirmed before it
 *   kept as `prior`); someone else's addition is named, for the Requester (or
 *   a stand-in) to confirm. The request stays in its thread (decision 24):
 *   nothing moves, and `why` isn't posted again;
 * - `unrelated`: "Please post that as a new request" in the thread;
 * - `none`: nothing posted.
 * Either of the last two closes again a request reopened for the reply once
 * its work was live (every Role ticket closed).
 */
async function judgeReply(issue: Full, record: RequestRecord, state: IntakeState, answer: IntakeAnswer, text: string, channel: string, children: Full[]) {
  const people = parsePeople(readFileSync('.github/policy/people.json', 'utf8'));
  const who = personOf(people, state.judge!)?.name ?? 'Someone';
  const { judge: _judged, ...rest } = state;
  const body = issue.body ?? '';
  if (answer.addition === 'addition') {
    const lateNow = rest.stage === 'confirmed' && children.length > 0;
    const next: IntakeState = lateNow ? { ...rest, late: true, prior: { n: rest.confirmedN ?? rest.n, items: rest.items, ...(rest.by ? { by: rest.by } : {}) } } : rest;
    console.log(`#${ticket}: ${who}'s reply is an addition${lateNow ? ', a late change' : ''}`);
    await nextStep(issue, body, record, next, answer, text, channel, state.judge === record.user ? null : who);
    return;
  }
  await post(`/issues/${ticket}`, { body: withState(body, rest) }, 'PATCH');
  if (answer.addition === 'unrelated') {
    await postToSlack({ channel: record.channel, thread: record.thread, text: REPLY.newRequest }, env('SLACK_BOT_TOKEN'));
    await comment(ticket, `${MARK.unrelated}\n${ghSafe(who)}'s later reply asks for something else, so its thread was told "${REPLY.newRequest}" and this request is unchanged (ADR-0016 decision 23).\n\n${text}`);
  } else if (rest.stage === 'summary' && state.judge === record.user) {
    // #961 (decision 28): the Requester's typed "ok" never starts the work; the thread says how.
    await postToSlack({ channel: record.channel, thread: record.thread, text: REPLY.useButtons }, env('SLACK_BOT_TOKEN'));
    await comment(ticket, `${MARK.noChange}\n${ghSafe(who)}'s reply changes nothing in the waiting Request Summary, so its thread was told how to start it: "${REPLY.useButtons}" (#961).\n\n${text}`);
  } else {
    await comment(ticket, `${MARK.noChange}\n${ghSafe(who)}'s later reply changes nothing in this request, so nothing was posted (#924).\n\n${text}`);
  }
  if (rest.stage === 'confirmed' && children.length && children.every((c) => c.state !== 'open')) {
    await post(`/issues/${ticket}`, { state: 'closed', state_reason: 'completed' }, 'PATCH');
    console.log(`#${ticket}: its work is live and nothing changed, so it closes again`);
  }
  console.log(`#${ticket}: ${who}'s reply judged ${answer.addition}`);
}

/** #922: one reply in a Slack request's thread. A Slack error is logged, never a stop: the GitHub work is done. */
async function tellThread(issue: Full, text: string) {
  const record = parseRequest(issue.body);
  if (!record) return console.log(`::warning::#${issue.number} has no Slack record: nothing told`);
  try {
    await postToSlack({ channel: record.channel, thread: record.thread, text }, env('SLACK_BOT_TOKEN'));
  } catch (e) {
    console.log(`::warning::#${issue.number}: couldn't reply in its Slack thread: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/**
 * #965 (decision 36): an urgent breakage pings the Project Manager in #web-pm
 * (channels.json), @mentioning their Slack member (people.json), and the
 * request says so. The Project Manager (8 Dec 2026): "ping at once": the first
 * urgent judgement pings, at intake or in the grilling (`opened` null) or at
 * the split, once per request (URGENT_MARK, written only once a ping went
 * out); when an already-pinged request's tickets open, #web-pm gets a short
 * note naming no one. A Slack or GitHub error is logged, never a stop: the
 * request's own work goes on. Only a comment that starts with the marker
 * counts, so text quoted in a comment can't forge it.
 */
async function pingUrgent(record: RequestRecord, channel: string, urgent: Urgent, opened: { count: number; waits: boolean } | null) {
  try {
    await pingUrgentOnce(record, channel, urgent, opened);
  } catch (e) {
    console.log(`::warning::#${ticket}: the urgent ping failed: ${e instanceof Error ? e.message : String(e)}`);
  }
}

async function pingUrgentOnce(record: RequestRecord, channel: string, urgent: Urgent, opened: { count: number; waits: boolean } | null) {
  const pinged = (await all<{ user: { login: string } | null; body: string }>(`/issues/${ticket}/comments`, 1000)).some((c) => c.user?.login === BOT && c.body.startsWith(URGENT_MARK));
  if (pinged && !opened) return console.log(`#${ticket}: urgent, the Project Manager was already pinged`);
  const pm = pmChannel(parseChannels(readFileSync('.github/policy/channels.json', 'utf8')));
  const link = `${env('GITHUB_SERVER_URL') || 'https://github.com'}/${env('GITHUB_REPOSITORY')}/issues/${ticket}`;
  const pmId = pmSlackId(parsePeople(readFileSync('.github/policy/people.json', 'utf8')));
  const text = !opened
    ? urgentEarlyPing({ name: record.name, channel, why: urgent.why, link, pm: pmId })
    : pinged
      ? urgentOpenedNote({ count: opened.count, waits: opened.waits, link })
      : urgentPing({ request: ticket, name: record.name, channel, why: urgent.why, link, pm: pmId, count: opened.count, waits: opened.waits });
  let sent = false;
  let told = pinged ? 'a short note posted in #web-pm' : 'pinged in #web-pm';
  try {
    if (!pm) throw new Error('channels.json has no Project Manager channel');
    await postToSlack({ channel: pm.id, text }, env('SLACK_BOT_TOKEN'));
    sent = !pinged;
  } catch (e) {
    told = `not posted in Slack (${quietAllMentions(e instanceof Error ? e.message : String(e))})`;
    console.log(`::warning::#${ticket}: ${told}`);
  }
  const what = opened
    ? `its ${opened.count === 1 ? 'ticket opened' : 'tickets opened'} with \`${URGENT_PRIORITY}\`, so ${opened.count === 1 ? 'it starts' : 'they start'} first`
    : `judged urgent while it is still being clarified, so its tickets will open with \`${URGENT_PRIORITY}\``;
  await comment(ticket, `${sent ? `${URGENT_MARK}\n` : ''}${pinged ? '' : `@${PROJECT_MANAGER}, `}urgent (ADR-0016 decision 36, #965): ${what}; ${told}.\n\n${quietAllMentions(urgent.why.trim()).replace(/<!--/g, '&lt;!--')}`);
}

const lateChild = (c: Full) => ({ number: c.number, open: c.state === 'open', labels: labels(c) });

/** #964: another Slack request as the overlap rules read it, with its Role tickets, or null when it doesn't exist. */
async function otherRequest(n: number): Promise<{ issue: Full; kids: Full[]; other: OtherRequest } | null> {
  let issue: Full;
  try {
    issue = await api<Full>(`/issues/${n}`);
  } catch (e) {
    if (e instanceof HttpError && [404, 410].includes(e.status)) return null;
    throw e;
  }
  const kids = issue.state === 'open' ? await all<Full>(`/issues/${n}/sub_issues`, 100) : [];
  const other: OtherRequest = {
    number: n,
    open: issue.state === 'open',
    author: issue.user?.login ?? '',
    labels: labels(issue),
    user: parseRequest(issue.body)?.user ?? null,
    stage: parseState(issue.body)?.stage ?? null,
    children: kids.map(lateChild),
  };
  return { issue, kids, other };
}

/** #964: the other request hears of the overlap once (its marker) on GitHub, then in its thread. */
async function tellOther(issue: Full, o: Overlap, opened: number[], link: string | null, selfFirst = false) {
  const mark = overlapRequestMark(ticket, o.outcome);
  const posted = (await all<{ user: { login: string } | null; body: string }>(`/issues/${issue.number}/comments`, 1000)).some((c) => c.user?.login === BOT && c.body.includes(mark));
  if (!posted) await comment(issue.number, overlapRequestComment(o.outcome, ticket, o.area, opened, selfFirst));
  await tellThread(issue, overlapOtherText(o.outcome, o.area, link, selfFirst));
}

/** #964 (decision 35): an ask's contradictions: each other request and its thread are told it waits for the Project Manager. */
async function tellContradictions(list: Overlap[]): Promise<Overlap[]> {
  const done: Overlap[] = [];
  const skipped: { request: number; why: string }[] = [];
  for (const o of list) {
    const got = await otherRequest(o.request);
    const why = got ? overlapIneligible(got.other, ticket) : "it doesn't exist";
    if (why) skipped.push({ request: o.request, why });
    else {
      await tellOther(got!.issue, o, [], null);
      done.push(o);
    }
  }
  await comment(ticket, `Overlaps with other Slack requests (#964):\n\n${overlapLines(done, skipped).join('\n')}`);
  return done;
}

type Overlaps = {
  combine: { issue: Full; o: Overlap; close: number[]; state: IntakeState; waits: string[] }[];
  order: { issue: Full; o: Overlap; blockers: Full[]; hold: Full[] }[];
  skipped: { request: number; why: string }[];
};

/**
 * #964 (decision 35, Q39): each overlap the split names, checked against
 * GitHub (slack-overlap.ts overlapPlan). A combine or order Q39 no longer
 * gives stops the run before anything is written.
 */
async function resolveOverlaps(record: RequestRecord, children: Full[], channelName: (id: string) => string): Promise<Overlaps | { stop: string }> {
  const out: Overlaps = { combine: [], order: [], skipped: [] };
  for (const o of slackOverlaps) {
    if (o.outcome === 'contradiction') continue;
    const got = await otherRequest(o.request);
    if (!got) {
      if (o.outcome === 'combine') return { stop: `it was to combine #${o.request}, but it doesn't exist` };
      out.skipped.push({ request: o.request, why: "it doesn't exist" });
      continue;
    }
    const plan = overlapPlan({ self: { number: ticket, user: record.user, children: children.map(lateChild) }, other: got.other, outcome: o.outcome });
    if (plan.do === 'stop') return { stop: plan.why };
    if (plan.do === 'skip') out.skipped.push({ request: o.request, why: plan.why });
    else if (plan.do === 'order') out.order.push({ issue: got.issue, o, blockers: got.kids.filter((k) => plan.blockers.includes(k.number)), hold: got.kids.filter((k) => plan.hold.includes(k.number)) });
    else {
      const theirs = parseRequest(got.issue.body)!;
      const gate = gateOf([], channelName(theirs.channel), []);
      out.combine.push({ issue: got.issue, o, close: plan.close, state: parseState(got.issue.body)!, waits: gate.start ? [] : gate.why });
    }
  }
  return out;
}

/**
 * #964: once the split's tickets are open, both threads are told (decision
 * 35). A combined request's Role tickets and the request itself close as not
 * planned, its thread pointed to this one's; an ordered one is told this
 * request is built after it. Returns the lines for the split's comment.
 */
async function applyOverlaps(parent: Full, record: RequestRecord, ov: Overlaps, opened: number[], ids: number[]): Promise<string[]> {
  const done: (Overlap & { selfFirst?: boolean })[] = [];
  let link: string | null = null;
  if (ov.combine.length) {
    try {
      link = await permalinkOf(record.channel, record.thread, env('SLACK_BOT_TOKEN'));
    } catch (e) {
      console.log(`::warning::#${ticket}: no link to its thread: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  for (const c of ov.combine) {
    for (const n of c.close) {
      await comment(n, overlapRequestComment('combine', ticket, c.o.area, opened));
      await post(`/issues/${n}`, { state: 'closed', state_reason: 'not_planned' }, 'PATCH');
    }
    await tellOther(c.issue, c.o, opened, link);
    await post(`/issues/${c.issue.number}`, { state: 'closed', state_reason: 'not_planned' }, 'PATCH');
    await tellThread(parent, overlapSelfText('combine', c.o.area));
    done.push(c.o);
    console.log(`#${ticket}: combined #${c.issue.number} into it (#964)`);
  }
  for (const x of ov.order) {
    // A newer request split first: its tickets not started yet wait for this request's (Q39, the newer after the older).
    for (const h of x.hold) for (const id of ids) await post(`/issues/${h.number}/dependencies/blocked_by`, { issue_id: id });
    const selfFirst = !x.blockers.length && x.hold.length > 0;
    await tellOther(x.issue, x.o, opened, null, selfFirst);
    await tellThread(parent, overlapSelfText('order', x.o.area, selfFirst));
    done.push({ ...x.o, selfFirst });
    console.log(`#${ticket}: ${selfFirst ? `built before #${x.issue.number}` : `built after #${x.issue.number}`} (#964)`);
  }
  return overlapLines(done, ov.skipped);
}

/**
 * #922 (part (c) of #18; ADR-0016 decisions 2, 10, 12 and 21, Q5 on #18): a
 * confirmed Slack request becomes one Role ticket per piece, with native
 * blockers, each carrying the confirmed Request Summary, the first name, the
 * first message word for word, the channel first posted in and the links to
 * its attachments (slack-split.ts slackChildHead). The gate is the whole
 * request's (gateOf): content and repair start at once; design, layout or SEO
 * anywhere in it, or a request living in #web-design or #web-seo, makes every
 * ticket wait with `needs-info` and a "Go ahead?" question to the Project
 * Manager, whose own comment restarts it. Then one reply in its thread.
 */
async function slackSplit(parent: Full, tickets: NewTicket[], related: Related[], text: string) {
  const record = parseRequest(parent.body);
  let state = parseState(parent.body);
  if (!record || state?.stage !== 'confirmed') return stop(`#${ticket}'s Request Summary isn't confirmed, so nothing was split (#922).`);
  // #924: a late change reads the request's Role tickets (latePlan).
  const children = state.late ? await all<Full>(`/issues/${ticket}/sub_issues`, 100) : [];
  const channels = parseChannels(readFileSync('.github/policy/channels.json', 'utf8'));
  const name = (id: string) => channelById(channels, id)?.name ?? id;
  // #964 (decision 35, Q39): other Slack requests it overlaps, checked before anything is written.
  const ov = await resolveOverlaps(record, children, name);
  if ('stop' in ov) return stop(`${ov.stop} (#964, Q39). Nothing was split.`);
  for (const c of ov.combine) {
    const merged = combinedState(state, c.state, c.waits);
    if (!merged.ok) return stop(`it was to combine #${c.issue.number}, but ${merged.why} (#964). Nothing was split.`);
    state = merged.state;
  }
  const ahead = ov.order.flatMap((x) => x.blockers);
  // #965 (decision 36): an urgent breakage's tickets jump the queue.
  const priority = slackUrgent ? URGENT_PRIORITY : undefined;
  const channelName = channelById(channels, record.channel)?.name ?? null;
  // #924 (decision 24): what made an earlier split wait still counts.
  const gate = gateOf(
    tickets.map((t) => t.change!),
    channelName,
    state.strict ?? [],
  );
  // #924: the state first (a late change cleared, what makes it wait kept), so a re-run never splits twice.
  const { late: _late, prior: _prior, ...settled } = state;
  const next: IntakeState = { ...settled, ...(gate.start ? {} : { strict: [...new Set([...(state.strict ?? []), ...gate.why])] }) };
  // #947: a late change's split keeps `late` until it finishes (lateSplit writes `next` last), so a re-run finishes it.
  const lateNow = !!state.late && children.length > 0;
  if (!lateNow) await post(`/issues/${ticket}`, { body: withState(parent.body ?? '', next) }, 'PATCH');
  const head = slackChildHead({ request: ticket, record, state, channelName: name, attachments: attachmentsOf(parent.body) });
  const waitFor = gate.start ? null : () => goAheadComment({ request: ticket, name: record.name, channel: name(record.channel), why: gate.why, pm: PROJECT_MANAGER });
  if (lateNow) return lateSplit(parent, tickets, related, text, children, { record, state, gate, head, waitFor, channelName, ov, priority, next });
  const { lines, opened, ids } = await open(parent, tickets, { head, waitFor, blockers: ahead, priority });
  const overlaps = [...(await tellRelated(related, [], opened)), ...(await applyOverlaps(parent, record, ov, opened, ids))];
  const gateLine = gate.start
    ? 'Content and repair only, so every ticket starts at once (#922).'
    : `It changes ${gate.why.join(', ')}, so every ticket waits for your go-ahead with \`${NEEDS_INFO}\` and a "Go ahead?" question (Q5 on #18): comment on each from your own account to start it.`;
  const kinds = inOrder(tickets).map((t) => `${t.key}: ${t.change}`).join(', ');
  await comment(
    ticket,
    `${MARK.split}\n${gate.start ? '' : `@${PROJECT_MANAGER}, `}Split the confirmed Request Summary into ${tickets.length} Role ticket${tickets.length > 1 ? 's' : ''} (${kinds}):\n\n${[...lines, ...overlaps].join('\n')}\n\n${gateLine}\n\n${text}`,
  );
  await tellThread(parent, openedText(tickets.length, gate));
  if (slackUrgent) await pingUrgent(record, name(record.channel), slackUrgent, { count: opened.length, waits: !gate.start });
  console.log(`#${ticket}: Slack request split, ${gate.start ? 'started' : 'waiting for the go-ahead'}`);
}

/**
 * #924 (decisions 23 and 24): a confirmed late change, split (latePlan):
 * - `rewrite` (no Role ticket started yet): the old tickets close as not
 *   planned first, so none starts beside its replacement, then the split of
 *   the whole revised summary opens, and each old ticket names its replacements;
 * - `add`: the model's tickets (only what the change adds) open in the same
 *   request, each also blocked by every ticket being built; a request reopened
 *   once its work was live gets them with no such blocker.
 * Stricter than before (decision 24): the new tickets wait for the go-ahead,
 * and so does every open ticket not started yet; the thread is told why.
 * #947: safe to run again. The plan, the tickets opened and each step done
 * are kept in the request's apply-steps marker, and `late` is cleared (with
 * `next`, and the marker) only once the split finishes. A re-run keeps the
 * first plan, closes as not planned what a stopped attempt half opened (or
 * stops for a person when one of those has started), and does each step once.
 */
async function lateSplit(
  parent: Full,
  tickets: NewTicket[],
  related: Related[],
  text: string,
  children: Full[],
  o: { record: RequestRecord; state: IntakeState; gate: ReturnType<typeof gateOf>; head: string; waitFor: ((n: number) => string) | null; channelName: string | null; ov: Overlaps; priority?: string; next: IntakeState },
) {
  const steps = readSteps(parent.body);
  if (steps.unreadable) return stop(`its apply-steps marker on #${ticket} doesn't read, so nothing was split, in case an earlier try opened tickets (#947). Fix or remove the marker's first line, then run it again.`);
  let body = parent.body ?? '';
  // What a stopped attempt half opened: closed as not planned, unless one has started (then a person decides).
  const closeHalfOpened = async (made: number[]) => {
    const half = await Promise.all(made.map((n) => api<Full>(`/issues/${n}`)));
    // #1225: `awaiting-pm` has started too (its pull request waits for the Project Manager).
    const going = half.filter((i) => i.state === 'open' && [IN_PROGRESS, NEEDS_HUMAN, AWAITING_PM].some((l) => labels(i).includes(l)));
    if (going.length) return `an earlier try at this late split stopped halfway, and ${going.map((i) => `#${i.number}`).join(', ')}, which it opened, has started since, so nothing more was split (#947). Close or keep it by hand, then run the split again.`;
    for (const i of half) if (i.state === 'open') await post(`/issues/${i.number}`, { state: 'closed', state_reason: 'not_planned' }, 'PATCH');
    return null;
  };
  // An older late change's split that stopped halfway, replaced by this one (#961's Add something, or a later reply):
  // what it half opened closes first, and the new plan leaves those tickets out.
  const stale = steps.late && steps.late.n !== o.state.n && !steps.late.opened ? steps.late.made : [];
  if (stale.length) {
    const why = await closeHalfOpened(stale);
    if (why) return stop(why);
  }
  const current = children.filter((c) => !stale.includes(c.number));
  const late: LateSteps =
    steps.late?.n === o.state.n
      ? steps.late
      : { n: o.state.n, plan: latePlan(current.map((c) => ({ number: c.number, open: c.state === 'open', labels: labels(c) }))), made: [], done: [] };
  const save = async (step?: LateStep) => {
    if (step) late.done.push(step);
    body = withSteps(body, { ...steps, late });
    await post(`/issues/${ticket}`, { body }, 'PATCH');
  };
  if (steps.late?.n !== o.state.n) await save();
  const { plan } = late;
  const before = gateOf([], o.channelName, o.state.strict ?? []);
  const isStricter = stricter(o.gate, before);
  if (plan.do === 'rewrite' && !late.done.includes('closed')) {
    for (const c of plan.close) await post(`/issues/${c}`, { state: 'closed', state_reason: 'not_planned' }, 'PATCH');
    await save('closed');
  }
  // #964: the opened tickets' ids, for an ordered overlap's blockers; read again on a re-run that finds them opened.
  let ids: number[] | null = null;
  if (!late.opened) {
    if (late.made.length) {
      const why = await closeHalfOpened(late.made);
      if (why) return stop(why);
      late.made = [];
      await save();
    }
    const blockers = plan.do === 'add' ? current.filter((c) => plan.blockers.includes(c.number)) : [];
    const made = await open(parent, tickets, {
      head: o.head,
      waitFor: o.waitFor,
      blockers: [...blockers, ...o.ov.order.flatMap((x) => x.blockers)],
      priority: o.priority,
      onOpened: async (n) => {
        late.made.push(n);
        await save();
      },
    });
    ids = made.ids;
    Object.assign(late, { opened: made.opened, lines: made.lines, made: [] });
    await save();
  }
  const opened = late.opened!;
  const lines = late.lines!;
  if (plan.do === 'rewrite') {
    for (const c of plan.close.filter((x) => !late.told?.includes(x))) {
      await comment(c, rewrittenComment(ticket, o.state.n, opened));
      late.told = [...(late.told ?? []), c];
      await save();
    }
  }
  if (plan.do === 'add' && isStricter && !o.gate.start && !late.done.includes('held')) {
    const gate = o.gate;
    for (const c of children.filter((x) => plan.waiting.includes(x.number) && !late.held?.includes(x.number) && !labels(x).includes(NEEDS_INFO))) {
      await comment(c.number, goAheadComment({ request: ticket, name: o.record.name, channel: o.channelName ?? o.record.channel, why: gate.why, pm: PROJECT_MANAGER }));
      await post(`/issues/${c.number}/labels`, { labels: [NEEDS_INFO] });
      late.held = [...(late.held ?? []), c.number];
      await save();
    }
    await save('held');
  }
  const heldBack = late.held ?? [];
  const overlaps = await tellRelated(related, children.map((c) => c.number), opened);
  const what =
    plan.do === 'rewrite'
      ? `Nothing had started, so the old Role tickets (${plan.close.map((c) => `#${c}`).join(', ')}) closed as not planned and these take their place:`
      : `The change becomes ${opened.length} new Role ticket${opened.length > 1 ? 's' : ''} in this request${plan.blockers.length ? `, each blocked by the work being built (${plan.blockers.map((c) => `#${c}`).join(', ')})` : ''}:`;
  const gateLine = o.gate.start
    ? 'Content and repair only, so the new tickets start at once.'
    : `It changes ${o.gate.why.join(', ')}, so the new tickets wait for your go-ahead with \`${NEEDS_INFO}\` and a "Go ahead?" question (Q5 on #18)${isStricter ? '. This is stricter than before, so the stricter rule applies from now on (ADR-0016 decision 24)' : ''}${heldBack.length ? `, and so do the tickets not started yet: ${heldBack.map((c) => `#${c}`).join(', ')}` : ''}.`;
  if (!late.done.includes('comment')) {
    // #964: the overlaps are applied once, with the comment that names them.
    ids ??= (await Promise.all(opened.map((n) => api<Full>(`/issues/${n}`)))).map((i) => i.id);
    overlaps.push(...(await applyOverlaps(parent, o.record, o.ov, opened, ids)));
    await comment(
      ticket,
      `${MARK.lateSplit}\n${o.gate.start ? '' : `@${PROJECT_MANAGER}, `}Request Summary ${o.state.n}, a late change, confirmed (ADR-0016 decision 23, #924). ${what}\n\n${[...lines, ...overlaps].join('\n')}\n\n${gateLine}\n\n${text}`,
    );
    await save('comment');
  }
  // Finished: `late` cleared, what makes it wait kept, and the marker's late steps gone, in one write.
  await post(`/issues/${ticket}`, { body: withSteps(withState(body, o.next), { ...steps, late: undefined }) }, 'PATCH');
  await tellThread(parent, lateOpenedText({ count: opened.length, plan, gate: o.gate, stricter: isStricter }));
  if (slackUrgent) await pingUrgent(o.record, o.channelName ?? o.record.channel, slackUrgent, { count: opened.length, waits: !o.gate.start });
  console.log(`#${ticket}: late change split (${plan.do}), ${o.gate.start ? 'started' : 'waiting for the go-ahead'}`);
}

await main();
