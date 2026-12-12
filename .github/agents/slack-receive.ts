// dispatcher.yml's `slack` job (#863, #920, #921): one `repository_dispatch` kind
// `slack` from the Worker. Checks who sent it and its shape again
// (slack-rules.ts), records it in the run summary, then (slack-intake.ts):
//
// - a new top-level message in a Request Channel (channels.json) from someone
//   in people.json: opens one `slack-request` issue as chesamel-records
//   (#1247, slack-records.ts openRequest), with the
//   marker, the first name and the words (Q1 on #18), unless that message
//   already has one, and sends kind `request` for it, so the dispatcher's
//   `event` job starts the Coordinator's `intake`. No reply here: the
//   Coordinator's judgement replies (not a request, taken in, or moved);
// - a new top-level message anywhere else: "Received" in its thread, as
//   before (since #865, never in #web-pm: see the end of this list);
// - a thread reply or a button click (#921, slack-summary.ts threadStep): on
//   the open request whose thread it is, from its Requester only: Confirm,
//   Change something, Cancel request or a typed "cancel" are done here, with
//   no model; any other reply is copied onto the issue (Q2 on #18), and an
//   answer to the Requester's question, or to Change something, sends kind
//   `slack-restart`, so the Coordinator's intake runs again. Since #923 an
//   allowed stand-in (slack-summary.ts mayStandIn: after the 24-hour
//   reminder, someone listed who has posted in the thread, or the Project
//   Manager) answers as the Requester would, and is named ("Confirmed by
//   <first name>, standing in for <first name>"); anyone else listed who
//   types a reply is noted in the state's `posted`. Anyone else's, or a
//   thread with no open request, is recorded only.
// - #924: a typed reply that may change the request (slack-summary.ts
//   threadStep's `judge`) names its writer in the state and sends
//   `slack-restart`, so the intake judges it; a request whose work is live
//   (closed as completed, slack-split.ts liveRequest) reopens first. A late
//   change's Confirm asks for its split, keeping the attachments already kept.
// - #944: Cancel request, or a typed "cancel", while a late change is still
//   being settled drops only the change (slack-remind.ts cancelStep): the
//   request keeps the summary confirmed before it and carries on.
// - #961: Confirm and Change something are now That's everything, start and
//   Add something (same action ids); the Requester's typed reply to a waiting
//   summary is judged too (slack-summary.ts threadStep).
// - #922: Confirm also keeps the request's attachments on the `attachments`
//   branch (one over 25 MB gets the thread's link reply), writes them into the
//   request's body, and sends kind `request` again, so the dispatcher starts
//   the Coordinator's `split` of the confirmed Request Summary.
// - #952: a Preview's Needs changes from the Requester asks "What should be
//   different?"; their next typed reply is copied onto the request and the
//   pull request and sends kind `fix` (chesamel-bot's token), and the
//   request's second Needs changes adds `needs-human` to it and its open pull
//   requests instead (slack-approval.ts).
// - #928: the same top-level message delivered again (a re-run, or a repeat
//   from the Worker) finds its record; while it is open with no Coordinator
//   outcome yet (coordinator-rules.ts intakeNotStarted), kind `request` is
//   sent again, so a dispatch that failed after the issue opened is retried.
// - #929: a message's record is looked up among the open `slack-request`
//   issues, and only when none is it, among the 100 closed ones updated last,
//   then by one issue search for its Slack `ts` among the closed ones
//   (findRecord), never by listing every record of any state.
// - #953: once a Preview has had its 24-hour reminder (slack-due.ts), a
//   stand-in (someone listed who has posted in the thread, or the Project
//   Manager) may press Approve or Needs changes for the Requester; the record
//   and the thread name them ("Approved in Slack by <first name>, standing in
//   for <first name>"), and their reply answers "What should be different?".
// - #968 (decision 40, Q42): the Requester edited or deleted the request's
//   first message (`slack.change`, slack-edits.ts). An edit gets one reply
//   asking for the change as a reply; a deletion before the request is
//   confirmed cancels it ("Your message was deleted, so I've cancelled this.
//   No work had started."), after that it goes to the Project Manager, and
//   either way its words leave the issue ("Deleted in Slack by <first name>").
// - #963 (decision 32): the Project Manager stands in at any time, with no
//   reminder first; the Requester's typed handover ("handing this to Priya",
//   slack-handover.ts) makes the named listed person the Requester.
// - #936 (decision 14 on #18): while Role tickets of the request wait with
//   `needs-info` on a question for the Requester (asked in the thread by
//   slack-progress.ts), the Requester's next typed reply is copied onto each
//   of them and sends kind `slack-restart` for each, so the dispatcher
//   restarts them as the Project Manager's answer would; it comes before any
//   late-change judging (#924).
//
// - #1297: everything from #web-selftest, the Slack self-test's channel
//   (channels.json's `test` channel), goes first to slack-self-test.ts
//   (answerSelfTest): one fixed reply to a new message, and nothing else.
// - #865: everything from #web-pm, the Project Manager's channel, goes to
//   slack-pm-receive.ts (webPm): no "Received", no request.
// - #1131: a press's record (Approve, Needs changes and its reply, a Lesson
//   answer) is posted with chesamel-records' token, RECORDS_TOKEN
//   (slack-records.ts), and only chesamel-records' records are read back.
//
//   GITHUB_EVENT_PATH=event.json GITHUB_TOKEN=… RECORDS_TOKEN=… GITHUB_REPOSITORY=owner/repo SLACK_BOT_TOKEN=… node .github/agents/slack-receive.ts

import { appendFileSync, readFileSync } from 'node:fs';
import { BOT, NEEDS_HUMAN, NEEDS_INFO, PROJECT_MANAGER, SLACK_REQUEST, SLACK_REQUEST_AUTHOR, ticketOf } from './engine.ts';
import { pendingRequesterQuestion } from './audience-github.ts';
import { downloadFile, fileInfo, postPrivately, postToSlack } from './slack.ts';
import { takeButtonsOff } from './slack-buttons.ts';
import {
  PREVIEW_REPLY,
  PR_MARK,
  approvedText,
  changesComment,
  changesRequestComment,
  changesSentOn,
  changesSinceRestart,
  changesWithPm,
  isPreviewAction,
  mayStandInOnPreview,
  needsChangesPressComment,
  parsePreviewAction,
  previewStandInText,
  previewStep,
} from './slack-approval.ts';
import { RECORDS_LOGIN, approvalRecord, approvedBy, changeOf, pmApprovedBy, pmWait, strictOf } from './slack-approved.ts';
import { openRequest, postRecord, pressOf, type Press } from './slack-records.ts';
import { coordinatorRunInFlight, intakeNotStarted } from './coordinator-rules.ts';
import { pmOnly, type ChangedFile } from '../policy/policy.ts';
import { receivedReply, slackPayloadProblem, slackSummary, type SlackPayload } from './slack-rules.ts';
import { closedRecordQuery, filesFailedText, parseChannels, parsePeople, parseRequest, personOf, requestBody, requestTitle, sameMessage, sameThread, type RequestRecord } from './slack-intake.ts';
import { answerSelfTest, receiveRoute } from './slack-self-test.ts';
import { PM_KIND, REPLY, cancelPlan, parseAction, cancelReply, carried, parseState, replyComment, standInText, threadStep, ticketsWithOpenPulls, tooEarlyText, withState, type IntakeState } from './slack-summary.ts';
import { handoverComment, handoverStep, handoverText, standInWhy, withRequester, type HandoverStep } from './slack-handover.ts';
import { ATTACHMENTS_BRANCH, SKIP_PAGES, attachmentPlan, attachmentUrl, attachmentsOf, liveRequest, tooBigText, withAttachments, type KeptAttachments } from './slack-split.ts';
import { ALREADY_DROPPED_TEXT, cancelStep, cancelledChangeComment, cancelledChangeReply, dropLate, waitAnswered, waitStarts } from './slack-remind.ts';
import { startOwedCheck } from './slack-late-check.ts';
import { HttpError, all, api, dispatch, labels, post, removeLabel, repo, type Issue } from './github.ts';
import { CHANGE_LOOKS, CHANGE_WAIT_MS, DELETED_MARK, DELETED_REPLY, EDIT_ASKED_MARK, deleteStep, editStep, withoutWords } from './slack-edits.ts';
import { isRequestChannel } from './slack-intake.ts';
import { GO_AHEAD_MARK, progressText } from './slack-split.ts';
import { webPm } from './slack-pm-receive.ts';
import { isStatusQuestion, partState, statusText } from './slack-status.ts';
import { PARKED } from './engine.ts';

const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH ?? '', 'utf8')) as { client_payload?: unknown; sender?: { login?: string } };
const summary = (text: string) => {
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
};
const slackToken = process.env.SLACK_BOT_TOKEN ?? '';
const comment = (n: number, body: string) => post(`/issues/${n}/comments`, { body });

async function intake(p: SlackPayload): Promise<string> {
  const people = parsePeople(readFileSync('.github/policy/people.json', 'utf8'));
  const person = personOf(people, p.slack.user);
  // The Worker already gave them "Please ask the Project Manager to add you".
  if (!person) return 'nothing: the member is not in people.json';
  // #929: the open records first; a closed one (not a request, say) only then (findRecord).
  const isThis = (i: Issue) => sameMessage(parseRequest(i.body), p.slack.channel, p.slack.thread);
  const known = await findRecord(p.slack.thread, isThis, isThis);
  if (known) return knownRecord(known);
  const channels = parseChannels(readFileSync('.github/policy/channels.json', 'utf8'));
  const words = p.message.replace(/\r\n/g, '\n');
  const record = { channel: p.slack.channel, thread: p.slack.thread, user: person.slack, name: person.name, files: p.slack.files, first: { channel: p.slack.channel, thread: p.slack.thread }, words };
  // #1247: opened with chesamel-records' token (openRequest), never chesamel-bot's, whose request would start nothing.
  const issue = await openRequest(requestTitle(record), requestBody(record, channels));
  await dispatch({ kind: 'request', ticket: issue.number, actor: BOT, message: `#${issue.number}: a Slack request (#920)` });
  return `opened #${issue.number} (\`${SLACK_REQUEST}\`) and asked for the Coordinator's intake`;
}

/**
 * #963 (ADR-0016 decision 32): the Requester typed a handover. The marker
 * names the new Requester, so every later step reads them as the Requester;
 * the old one is noted as having posted in the thread (decision 26); the issue
 * records it and the thread is told. A handover that can't be done (someone
 * unlisted, two of that name, themselves) only gets a reply.
 */
async function handover(issue: Issue, record: RequestRecord, state: IntakeState | null, step: HandoverStep): Promise<string> {
  const n = issue.number;
  const here = { channel: record.channel, thread: record.thread };
  if (step.do === 'reply') {
    await postToSlack({ ...here, text: step.text }, slackToken);
    return `#${n}: a handover that couldn't be done; replied "${step.text}" (#963)`;
  }
  let body = withRequester(issue.body ?? '', step.to);
  if (state && !(state.posted ?? []).includes(record.user)) body = withState(body, { ...state, posted: [...(state.posted ?? []), record.user] });
  await post(`/issues/${n}`, { body }, 'PATCH');
  await comment(n, handoverComment({ from: record.name, to: step.to.name }));
  await postToSlack({ ...here, text: handoverText({ from: record.name, to: step.to }) }, slackToken);
  return `#${n}: handed over by ${record.name} to ${step.to.name}, who now counts as the Requester (#963)`;
}

/** A record counts only when chesamel-records opened it (Q1 on #18, #1247), never a pull request. */
const ours = (i: Issue) => !i.pull_request && i.user?.login === SLACK_REQUEST_AUTHOR;

/** A record as GitHub lists it; a closed one says why it closed (slack-split.ts liveRequest reads it). */
type RecordIssue = Issue & { state_reason?: string | null };

/**
 * #929 (#432): a Slack message's record, without listing every
 * `slack-request` issue of any state: the open records first (`open`
 * matches), then the 100 closed ones updated last, then one issue search for
 * the message's `ts` among the closed ones (`closedMatch` for both). The
 * recent page covers a record closed moments ago that the search hasn't
 * indexed yet; the search covers older ones. Null when none matches.
 */
async function findRecord(ts: string, open: (i: RecordIssue) => boolean, closedMatch: (i: RecordIssue) => boolean): Promise<RecordIssue | null> {
  const found = (await openRecords()).find(open);
  if (found) return found;
  for (const closed of [() => recentlyClosedRecords(), () => closedRecordsAt(ts)]) {
    const hit = (await closed()).filter(closedMatch)[0];
    if (hit) return hit;
  }
  return null;
}

/** #929 (#432): the open `slack-request` records, not every one of any state. */
async function openRecords(): Promise<RecordIssue[]> {
  return (await all<RecordIssue>(`/issues?state=open&labels=${SLACK_REQUEST}`, 1000)).filter(ours);
}

/** #929: the 100 closed `slack-request` records updated last, one page. */
async function recentlyClosedRecords(): Promise<RecordIssue[]> {
  return (await api<RecordIssue[]>(`/issues?state=closed&labels=${SLACK_REQUEST}&sort=updated&direction=desc&per_page=100`)).filter(ours);
}

/**
 * #929 (#432): the closed `slack-request` records whose body holds this Slack
 * `ts`, by one issue search (slack-intake.ts closedRecordQuery); each is still
 * matched against its marker by the caller. The query already asks for
 * closed issues; the state is checked again in case the index is behind.
 */
async function closedRecordsAt(ts: string): Promise<RecordIssue[]> {
  const q = closedRecordQuery(repo, ts);
  if (!q) return [];
  const found = await api<{ items: RecordIssue[] }>(`/search/issues?q=${encodeURIComponent(q)}&per_page=100`);
  return found.items.filter((i) => ours(i) && i.state === 'closed');
}

/**
 * #928 (#272): the same message delivered again finds its record. While the
 * Coordinator has left no outcome on it (coordinator-rules.ts
 * intakeNotStarted), the `request` dispatch is sent again, so one that failed
 * after the issue opened still reaches the Coordinator; otherwise nothing.
 */
async function knownRecord(known: Issue): Promise<string> {
  const n = known.number;
  const comments = known.state === 'open' ? await all<{ user: { login: string } | null; body: string | null }>(`/issues/${n}/comments`, 1000) : [];
  const again = intakeNotStarted({ open: known.state === 'open', labels: labels(known), body: known.body, comments: comments.map((c) => ({ author: c.user?.login, body: c.body })) });
  if (!again) return `nothing: this message is already #${n}`;
  // A run already queued or running takes it in; a second would reply in its thread twice.
  if (coordinatorRunInFlight(await coordinatorRuns(), n)) return `nothing: this message is already #${n}, and a Coordinator run for it is queued or running`;
  await dispatch({ kind: 'request', ticket: n, actor: BOT, message: `#${n}: a Slack request, its intake asked for again (#928)` });
  return `this message is already #${n}, with no Coordinator outcome yet, so its intake was asked for again (#928)`;
}

/**
 * #928: role-coordinator.yml's latest runs, read with the job's own token
 * (JOB_TOKEN, `actions: write`, which reads them too). Without it, none:
 * the dispatch is then sent again on the record's facts alone.
 */
async function coordinatorRuns(): Promise<{ display_title: string; status: string | null }[]> {
  const token = process.env.JOB_TOKEN ?? '';
  if (!token) {
    console.log('::warning::No JOB_TOKEN: the Coordinator runs in flight were not read (#928)');
    return [];
  }
  const res = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/role-coordinator.yml/runs?per_page=50`, {
    headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json' },
  });
  if (!res.ok) throw new Error(`role-coordinator.yml runs: ${res.status} ${await res.text()}`);
  return ((await res.json()) as { workflow_runs: { display_title: string; status: string | null }[] }).workflow_runs;
}

/** #921: a thread reply or a button click, on the open request whose thread it is. */
async function thread(p: SlackPayload): Promise<string> {
  // #924: a request closed as completed (its work is live) still takes a later change, so closed records count too;
  // #929: looked for among the closed ones (findRecord) only when no open record lives in it.
  const isThis = (i: Issue) => sameThread(parseRequest(i.body), p.slack.channel, p.slack.thread);
  const issue = await findRecord(p.slack.thread, isThis, (i) => isThis(i) && liveRequest(i));
  // #966 (decision 37): "Where's my request?" gets a plain status at once, before anything else, with no model;
  // with no open or live record, any record in the thread (a closed one) answers it.
  if (!p.slack.action && isStatusQuestion(p.message)) return statusAnswer(p, issue ?? (await findRecord(p.slack.thread, isThis, isThis)));
  if (!issue) return 'recorded only: no open Slack request, nor one whose work is live, lives in this thread';
  const record = parseRequest(issue.body)!;
  const people = parsePeople(readFileSync('.github/policy/people.json', 'utf8'));
  // Q1 on #18: a record counts only for someone in people.json.
  if (!personOf(people, record.user)) return `recorded only: #${issue.number}'s Requester isn't in people.json`;
  // #950: a Preview's Approve or Needs changes, on one of the request's pull requests.
  if (isPreviewAction(p.slack.action)) return previewClick(p, issue, record);
  const state = parseState(issue.body);
  const live = issue.state !== 'open';
  // #963 (decision 32): the Requester's typed handover, before anything else reads the reply (a status question, #966, is answered first: "nothing more in it" means it never names a handover).
  const hand = handoverStep({ user: p.slack.user, requester: record.user, text: p.message, action: p.slack.action, open: !live, state, people });
  if (hand) return handover(issue, record, state, hand);
  // #924: a confirmed request with Role tickets judges a later typed reply (decision 23).
  const children = !live && state?.stage === 'confirmed' && !p.slack.action ? await all<Issue>(`/issues/${issue.number}/sub_issues`, 100) : [];
  const split = live || children.length > 0;
  // #936 (decision 14 on #18): the open Role tickets whose needs-info question is the Requester's, asked in this thread.
  const asking: number[] = [];
  if (p.slack.user === record.user)
    for (const c of children.filter((c) => c.state === 'open' && labels(c).includes(NEEDS_INFO) && !labels(c).includes(NEEDS_HUMAN)))
      // As slack-progress.ts reads it (a comment after the label), so both agree on whose question it is.
      if (
        await pendingRequesterQuestion(c.number, 0).catch((e: Error) => {
          console.log(`::warning::#${c.number}: couldn't read its question, so this reply doesn't answer it: ${e.message}`);
          return null;
        })
      )
        asking.push(c.number);
  const step = threadStep({ issue: issue.number, open: true, requester: record.user, user: p.slack.user, state, labels: labels(issue), text: p.message, action: p.slack.action, people, split, asking });
  const here = { channel: record.channel, thread: record.thread };
  const n = issue.number;
  const body = issue.body ?? '';
  // #924: its work is live, so nothing is left to cancel.
  if (live && step.do === 'cancel') return `recorded only (#${n}): its work is live, so there is nothing to cancel`;
  // #924: a live request reopens for anything that carries it on; a fixed reply leaves it as it is.
  const carriesOn = (step.do === 'copy' && step.restart) || step.do === 'confirm' || step.do === 'change';
  if (live && carriesOn) {
    await post(`/issues/${n}`, { state: 'open' }, 'PATCH');
    await comment(n, `<!-- slack: reopened -->\nReopened: a later reply in its Slack thread, after its work was live, may change this request (ADR-0016 decision 23, #924).`);
  }
  // #923 (decision 26): who acted. A stand-in is named, with the Requester they stand in for.
  const actor = 'standIn' in step && step.standIn ? (personOf(people, p.slack.user)?.name ?? p.slack.user) : record.name;
  const standIn = 'standIn' in step && step.standIn ? { standIn: p.slack.user, for: record.name } : {};
  // #963 (decision 32): the Project Manager stands in at any time, so the record gives that reason, not the reminder.
  const pmStandIn = personOf(people, p.slack.user)?.kind === PM_KIND;
  const named = (kind: 'confirm' | 'change', plain: string) => ('standIn' in step && step.standIn ? `${standInText(kind, actor, record.name)} ${plain}` : plain);
  switch (step.do) {
    case 'ignore':
      return `recorded only (#${n}): ${step.why}`;
    case 'posted': {
      // #923: someone listed posted in the thread, so after the reminder they may stand in.
      await post(`/issues/${n}`, { body: withState(body, { ...state!, posted: [...(state!.posted ?? []), p.slack.user] }) }, 'PATCH');
      return `#${n}: noted ${personOf(people, p.slack.user)?.name ?? p.slack.user} as having posted in the thread (#923)`;
    }
    case 'reply':
      await postToSlack({ ...here, text: step.text }, slackToken);
      return `#${n}: replied "${step.text}"`;
    case 'answer': {
      // #936 (decision 14 on #18): the Requester's answer to their Role tickets' questions, copied onto each, each restarted.
      for (const t of step.tickets) {
        await comment(t, replyComment(record.name, p.message));
        await dispatch({ kind: 'slack-restart', ticket: t, actor: BOT, message: `#${t}: the Requester answered its question in Slack (#936)` });
      }
      return `#${n}: copied the Requester's answer onto ${step.tickets.map((t) => `#${t}`).join(', ')} and restarted ${step.tickets.length === 1 ? 'it' : 'them'} (slack-restart, #936)`;
    }
    case 'too-early':
      // #941: a listed person pressed before the 24-hour reminder; only they see why nothing happened.
      await postPrivately({ ...here, user: p.slack.user, text: tooEarlyText(record.name) }, slackToken);
      return `#${n}: told ${p.slack.user} privately that only ${record.name} can confirm it before the 24-hour reminder (#941)`;
    case 'copy': {
      // #924: a reply to judge names its writer in the state first (and notes them as having posted), so the intake knows whose it is.
      const writer = step.judge ? (personOf(people, p.slack.user)?.name ?? p.slack.user) : actor;
      if (step.judge) await post(`/issues/${n}`, { body: withState(body, { ...state!, judge: p.slack.user, ...(step.posted ? { posted: [...(state!.posted ?? []), p.slack.user] } : {}) }) }, 'PATCH');
      // #939: an answer to a question or an Add something stops its clock; the intake's next step starts a new one.
      else if (step.restart && waitAnswered(state)) await post(`/issues/${n}`, { body: withState(body, waitAnswered(state)!) }, 'PATCH');
      await comment(n, replyComment(writer, p.message));
      if (step.reply) await postToSlack({ ...here, text: step.reply }, slackToken);
      const who = step.judge ? `${writer}'s` : step.standIn ? `${actor}'s (standing in for ${record.name})` : "the Requester's";
      const why = step.judge ? `${writer} replied in Slack, which may change the request (#924)` : `${step.standIn ? 'a stand-in' : 'the Requester'} answered in Slack (#921, #923)`;
      if (step.restart) await dispatch({ kind: 'slack-restart', ticket: n, actor: BOT, message: `#${n}: ${why}` });
      return `#${n}: copied ${who} reply onto the issue${step.restart ? ` and restarted its intake (slack-restart${step.judge ? ', to judge it' : ''})` : ''}${step.reply ? `, replied "${step.reply}"` : ''}`;
    }
    case 'confirm': {
      // #932: the confirmed summary's buttons come off, and the state forgets them.
      const confirmed = withState(body, { ...state!, stage: 'confirmed', by: actor, ...standIn, buttons: undefined });
      await post(`/issues/${n}`, { body: confirmed }, 'PATCH');
      const how = step.standIn ? `${standInText('confirm', actor, record.name)} With That's everything, start in Slack, ${standInWhy(pmStandIn, 'summary')}` : `Confirmed by ${record.name} with That's everything, start in Slack (#961)`;
      await comment(n, `<!-- slack: confirmed -->\nRequest Summary ${step.n}: ${how} (ADR-0016 decisions 19, 21 and 26). It is in this issue's body, and wins where it differs from the original words.`);
      await takeButtonsOff({ channel: record.channel, issue: n, state, token: slackToken });
      await postToSlack({ ...here, text: step.standIn ? `${standInText('confirm', actor, record.name)} Thank you.` : REPLY.confirmed }, slackToken);
      // #924: a late change's confirm keeps the attachments already kept at the first confirm.
      const lateAgain = !!state?.late && !!attachmentsOf(body);
      // #922: the attachments are kept on the `attachments` branch, then the Coordinator splits it.
      const kept = lateAgain ? null : await keepAttachments(n, record.files, here);
      if (kept) await post(`/issues/${n}`, { body: withAttachments(confirmed, kept) }, 'PATCH');
      const message = lateAgain ? `#${n}: a late change confirmed in Slack, change its Role tickets (#924)` : `#${n}: Request Summary confirmed in Slack, split it (#922)`;
      await dispatch({ kind: 'request', ticket: n, actor: BOT, message });
      if (!kept) return `#${n}: late Request Summary ${step.n} confirmed; asked for its split (#924)`;
      return `#${n}: Request Summary ${step.n} confirmed; attachments kept ${kept.kept.length}, over 25 MB ${kept.tooBig.length}, failed ${kept.failed.length}; asked for the split`;
    }
    case 'change': {
      // #923: a stand-in's Change something (since #961, Add something) lets their next reply restart it too (mayStandIn's `change` stage).
      await post(`/issues/${n}`, { body: withState(body, { ...state!, stage: 'change', standIn: undefined, for: undefined, ...standIn, ...waitStarts() }) }, 'PATCH');
      const who = step.standIn ? `${actor}, standing in for ${record.name} ${standInWhy(pmStandIn, 'summary')},` : record.name;
      await comment(n, `<!-- slack: change -->\n${who} pressed Add something on Request Summary ${step.n} (#961). Their next reply in the thread restarts the Coordinator for a revised summary (ADR-0016 decision 20).`);
      await postToSlack({ ...here, text: named('change', REPLY.changeAsk) }, slackToken);
      return `#${n}: Add something on Request Summary ${step.n}`;
    }
    case 'cancel': {
      // #944: while a late change is being settled, only the change is dropped; a dropped change's own Cancel button only gets a reply.
      const how = cancelStep(state, parseAction(p.slack.action)?.n ?? null);
      if (how === 'drop-change') return cancelChange(issue, record, state!, here, step.standIn ? actor : null, pmStandIn);
      if (how === 'already-dropped') {
        await postToSlack({ ...here, text: ALREADY_DROPPED_TEXT }, slackToken);
        return `#${n}: Cancel pressed on a change already dropped; replied "${ALREADY_DROPPED_TEXT}" (#944)`;
      }
      return cancel(issue, record, state, here, step.standIn ? actor : null, pmStandIn);
    }
    case 'needs-changes':
      return changesReply(p, issue, record, state!, step);
  }
}

/**
 * #966 (ADR-0016 decision 37, Q31, Q40): a status question in a request's
 * thread, from anyone in people.json, gets the request's plain status
 * (slack-status.ts statusText) in the thread. Nothing is copied onto the
 * request and no run starts; a listed person other than the Requester is
 * only noted as having posted (decision 26, as threadStep's `posted`). The newest
 * request in the thread answers, a cancelled or closed one included.
 */
async function statusAnswer(p: SlackPayload, issue: Issue | null): Promise<string> {
  if (!issue) return 'recorded only: a status question, but no Slack request lives in this thread';
  const record = parseRequest(issue.body)!;
  const people = parsePeople(readFileSync('.github/policy/people.json', 'utf8'));
  if (!personOf(people, p.slack.user) || !personOf(people, record.user)) return `recorded only (#${issue.number}): a status question from, or about, someone not in people.json`;
  const n = issue.number;
  type Comment = { user: { login: string } | null; body: string | null };
  const reason = (i: Issue) => (i as Issue & { state_reason?: string | null }).state_reason ?? null;
  const children = await all<Issue>(`/issues/${n}/sub_issues`, 100);
  const strict = strictOf(issue.body);
  // Only an open part that isn't stopped can have a pull request worth reading.
  const mayHavePull = (c: Issue) => c.state === 'open' && ![NEEDS_HUMAN, NEEDS_INFO, PARKED].some((l) => labels(c).includes(l));
  const pulls = children.some(mayHavePull) ? await all<{ number: number; body: string | null; head: { sha: string; ref: string } }>('/pulls?state=open', 1000) : [];
  const parts = [];
  for (const c of children) {
    let goAhead = false;
    if (c.state === 'open' && labels(c).includes(NEEDS_INFO)) {
      const own = (await all<Comment>(`/issues/${c.number}/comments`, 1000)).filter((x) => x.user?.login === BOT);
      goAhead = (own.at(-1)?.body ?? '').includes(GO_AHEAD_MARK);
    }
    const pull = mayHavePull(c) ? pulls.find((x) => ticketOf(x.body, x.head.ref) === c.number) : undefined;
    let seen: Parameters<typeof partState>[0]['pull'] = null;
    if (pull) {
      const comments = await all<Comment>(`/issues/${pull.number}/comments`, 1000);
      seen = {
        previewPosted: comments.some((x) => x.user?.login === BOT && (x.body ?? '').startsWith(PR_MARK.preview(pull.head.sha))),
        approved: approvedBy(comments, pull.head.sha) !== null,
        needsPm: pmWait({ change: changeOf(c.body), strict }).needed,
        pmApproved: pmApprovedBy(comments, pull.head.sha) !== null,
      };
    }
    parts.push({ state: partState({ open: c.state === 'open', stateReason: reason(c), labels: labels(c), goAhead, pull: seen }), change: changeOf(c.body) });
  }
  const pm = people.find((x) => x.kind === PM_KIND)?.name ?? 'the Project Manager';
  const state = parseState(issue.body);
  const text = statusText({ requester: record.name, pm, open: issue.state === 'open', stateReason: reason(issue), labels: labels(issue), state, parts });
  // Decision 26: a listed person's status question still counts as having posted in the thread, so they may stand in later.
  const note = issue.state === 'open' && !!state && p.slack.user !== record.user && !(state.posted ?? []).includes(p.slack.user);
  if (note) await post(`/issues/${n}`, { body: withState(issue.body ?? '', { ...state!, posted: [...(state!.posted ?? []), p.slack.user] }) }, 'PATCH');
  await postToSlack({ channel: record.channel, thread: record.thread, text }, slackToken);
  return `#${n}: a status question${note ? ' (its asker noted as having posted, #923)' : ''}; replied "${text}" (#966)`;
}

/**
 * #952 (Q3 on #19): the Requester's reply to "What should be different?".
 * Copied onto the request and the pull request (the marked comment a fix run
 * reads and diary.yml records in its Role's Diary), then kind `fix` for its
 * ticket, unless it followed the request's second Needs changes, which went to
 * the Project Manager.
 */
async function changesReply(p: SlackPayload, issue: Issue, record: RequestRecord, state: IntakeState, step: { pr: number; sha: string; escalated: boolean; standIn?: boolean }): Promise<string> {
  const n = issue.number;
  const here = { channel: record.channel, thread: record.thread };
  // #953 (decision 26): the stand-in who pressed Needs changes answers it, named with the Requester they stand in for.
  const people = parsePeople(readFileSync('.github/policy/people.json', 'utf8'));
  const name = step.standIn ? (personOf(people, p.slack.user)?.name ?? p.slack.user) : record.name;
  const standIn = step.standIn ? { standInFor: record.name } : {};
  // The question is answered: the next reply is an ordinary one again.
  await post(`/issues/${n}`, { body: withState(issue.body ?? '', { ...state, changes: undefined }) }, 'PATCH');
  await comment(n, changesRequestComment({ pr: step.pr, name, words: p.message, escalated: step.escalated, ...standIn }));
  const pull = await api<{ state: string; body: string | null; head: { sha: string; ref: string } }>(`/pulls/${step.pr}`).catch((e: HttpError) => {
    if (e.status === 404) return null;
    throw e;
  });
  if (!pull || pull.state !== 'open') {
    await postToSlack({ ...here, text: PREVIEW_REPLY.closed }, slackToken);
    return `#${n}: Needs changes reply copied; pull request #${step.pr} is no longer open, so nothing is sent back`;
  }
  // The head it lands on now, so a fix run on that head reads it (context.ts, slackFixInput()).
  const head = pull.head.sha;
  // #1131: a record, so chesamel-records writes it (slack-records.ts).
  await postRecord(step.pr, changesComment({ sha: head, name, request: n, words: p.message, escalated: step.escalated, ...standIn }), pressOf(p));
  if (step.escalated) {
    await postToSlack({ ...here, text: PREVIEW_REPLY.changesNoted }, slackToken);
    return `#${n}: Needs changes reply copied onto #${step.pr} for the Project Manager (the second, #952); no fix round`;
  }
  const ticket = ticketOf(pull.body, pull.head.ref);
  if (!ticket) {
    await postToSlack({ ...here, text: PREVIEW_REPLY.toPm }, slackToken);
    return `::warning::#${n}: pull request #${step.pr} names no ticket, so its fix round can't start`;
  }
  await dispatch({ kind: 'fix', ticket, actor: BOT, message: String(step.pr) });
  await postToSlack({ ...here, text: PREVIEW_REPLY.changesSent }, slackToken);
  return `#${n}: Needs changes reply copied onto #${step.pr} at ${head.slice(0, 7)}; asked for a fix round on #${ticket} (kind fix, #952)`;
}

/** #952: the request's open pull requests, those whose ticket is one of its sub-issues. */
async function openPullsOf(request: number): Promise<number[]> {
  const children = new Set((await all<Issue>(`/issues/${request}/sub_issues`, 100)).map((c) => c.number));
  const pulls = await all<{ number: number; body: string | null; head: { ref: string } }>('/pulls?state=open', 1000);
  return pulls.filter((x) => children.has(ticketOf(x.body, x.head.ref) ?? 0)).map((x) => x.number);
}

/**
 * #952 (Q3 on #19): the Requester pressed Needs changes on a Preview. The
 * first on the request asks "What should be different?"; the second, counted
 * across all its pull requests, puts the request and its open pull requests to
 * the Project Manager with `needs-human` and tells the thread. Either way the
 * state keeps which pull request and head it was, for the reply.
 */
async function needsChanges(issue: Issue, record: RequestRecord, step: { pr: number; sha: string; escalate: boolean; by: { user: string; name: string; pm?: boolean } | null; press: Press }): Promise<string> {
  const n = issue.number;
  const here = { channel: record.channel, thread: record.thread };
  const state = parseState(issue.body);
  if (!state) return `recorded only (#${n}): it has no Request Summary state, so there is nothing to keep the question in`;
  // #953 (decision 26): a stand-in's press is theirs to answer, and they are named.
  const name = step.by ? step.by.name : record.name;
  const standIn = step.by ? { standInFor: record.name, ...(step.by.pm ? { standInPm: true } : {}) } : {};
  const said = (text: string) => (step.by ? `${previewStandInText('changes', step.by.name, record.name)} ${text}` : text);
  // #1131: the record before the state, so a press chesamel-records can't record leaves the request as it was.
  const saveState = () =>
    post(`/issues/${n}`, { body: withState(issue.body ?? '', { ...state, changes: { pr: step.pr, sha: step.sha, ...(step.escalate ? { escalated: true as const } : {}), ...(step.by ? { by: step.by.user } : {}) } }) }, 'PATCH');
  if (!step.escalate) {
    await postRecord(n, needsChangesPressComment({ pr: step.pr, sha: step.sha, name, escalate: false, open: [], pm: PROJECT_MANAGER, ...standIn }), step.press);
    await saveState();
    await postToSlack({ ...here, text: said(PREVIEW_REPLY.changesAsk) }, slackToken);
    return `#${n}: Needs changes on #${step.pr} at ${step.sha.slice(0, 7)}${step.by ? ` by ${step.by.name}, standing in for ${record.name}` : ''}; asked what should be different`;
  }
  const open = await openPullsOf(n);
  // The marked comment first, so status.yml's progress reply skips the `needs-human` below (the thread is told here).
  await postRecord(n, needsChangesPressComment({ pr: step.pr, sha: step.sha, name, escalate: true, open, pm: PROJECT_MANAGER, ...standIn }), step.press);
  await saveState();
  await post(`/issues/${n}/labels`, { labels: [NEEDS_HUMAN] });
  // `needs-human` on an agent pull request turns its auto-merge off (#286, status.yml's auto-merge-off).
  for (const x of open) await post(`/issues/${x}/labels`, { labels: [NEEDS_HUMAN] });
  await postToSlack({ ...here, text: said(PREVIEW_REPLY.changesToPm) }, slackToken);
  return `#${n}: second Needs changes (on #${step.pr}), so needs-human on the request and ${open.length ? open.map((x) => `#${x}`).join(', ') : 'no open pull request'} (#952)`;
}

/**
 * #950 (part (a) of #19; ADR-0016 decision 15, Q1 on #19): a Preview button
 * click (slack-approval.ts previewStep). The Requester's Approve on the head
 * whose Preview was posted leaves "Approved in Slack by <first name>" on the
 * pull request as chesamel-records (#1131, .github/policy/slack-approved.ts), replies in
 * the thread and runs the `Policy check` again (policy.yml, with the job's own
 * token, JOB_TOKEN, `actions: write`). Anyone else gets "only <first name> can
 * approve this", privately. Since #952 the Requester's Needs changes asks
 * "What should be different?" (needsChanges()), and the request's second puts
 * it to the Project Manager.
 */
async function previewClick(p: SlackPayload, issue: Issue, record: RequestRecord): Promise<string> {
  const a = parsePreviewAction(p.slack.action);
  const here = { channel: record.channel, thread: record.thread };
  let pr: Parameters<typeof previewStep>[0]['pr'] = null;
  let comments: { user: { login: string } | null; body: string | null }[] = [];
  const people = parsePeople(readFileSync('.github/policy/people.json', 'utf8'));
  // #951 (Q2 on #19): the Project Manager's press counts too, where their Approve is needed.
  const pms = people.filter((x) => x.kind === PM_KIND).map((x) => x.slack);
  // #953 (decision 26): who has posted in the thread, so may stand in once the Preview is reminded.
  const posted = parseState(issue.body)?.posted ?? [];
  const couldStandIn = mayStandInOnPreview({ user: p.slack.user, requester: record.user, people, posted });
  // #952: the Requester's Needs changes reads the same, and the request's own presses so far; #953: a possible stand-in's too.
  const reads = !!a && (p.slack.user === record.user || couldStandIn || (a.kind === 'approve' && pms.includes(p.slack.user)));
  let changesBefore = 0;
  let withPm = false;
  if (reads && a!.kind === 'changes') {
    const own = await all<{ user: { login: string } | null; body: string | null }>(`/issues/${issue.number}/comments`, 1000);
    // #1131: the presses are chesamel-records' records; chesamel-bot's copies never count.
    const bodies = own.filter((c) => c.user?.login === RECORDS_LOGIN).map((c) => c.body ?? '');
    // #974: counted since the last press that went to the Project Manager; until they restart it, every press goes to them.
    changesBefore = changesSinceRestart(bodies);
    withPm = changesWithPm(bodies, labels(issue));
  }
  if (a && reads) {
    const pull = await api<{ state: string; body: string | null; head: { sha: string; ref: string } }>(`/pulls/${a.pr}`).catch((e: HttpError) => {
      if (e.status === 404) return null;
      throw e;
    });
    const ticket = pull ? ticketOf(pull.body, pull.head.ref) : null;
    const parent = ticket
      ? await api<Issue>(`/issues/${ticket}/parent`).catch((e: HttpError) => {
          if (e.status === 404) return null;
          throw e;
        })
      : null;
    if (pull) {
      comments = await all<{ user: { login: string } | null; body: string | null }>(`/issues/${a.pr}/comments`, 1000);
      // #951: the ticket's change kind and the request's `strict`, as the `Policy check` reads them.
      const own = parent && parent.number === issue.number ? await api<Issue>(`/issues/${ticket}`) : null;
      const wait = own ? pmWait({ change: changeOf(own.body), strict: strictOf(parent!.body) }) : { needed: false, kinds: [] };
      pr = {
        open: pull.state === 'open',
        head: pull.head.sha,
        request: parent ? parent.number : null,
        previewPosted: comments.some((c) => c.user?.login === BOT && (c.body ?? '').startsWith(PR_MARK.preview(pull.head.sha))),
        approved: approvedBy(comments, pull.head.sha) !== null,
        needsPm: wait.needed,
        pmApproved: pmApprovedBy(comments, pull.head.sha) !== null,
        // #974: a reply kept for the Project Manager sent nothing back, so after their restart the same head takes the extra round.
        changesSent: changesSentOn(comments.filter((c) => c.user?.login === RECORDS_LOGIN).map((c) => c.body ?? ''), pull.head.sha),
        // #953: the head's Preview got its 24-hour reminder, so a stand-in may press.
        reminded: comments.some((c) => c.user?.login === BOT && (c.body ?? '').startsWith(PR_MARK.reminded(pull.head.sha))),
      };
    }
  }
  const pending = parseState(issue.body)?.changes ?? null;
  const step = previewStep({ request: issue.number, action: p.slack.action!, user: p.slack.user, requester: record.user, requesterName: record.name, pms, pr, pending, changesSoFar: changesBefore, withPm, people, posted });
  // #953 (decision 26): a stand-in's first name, for the record and the thread.
  const standInName = personOf(people, p.slack.user)?.name ?? p.slack.user;
  // #963 (decision 32): a Project Manager's stand-in gives that reason, not the reminder (people.json's kind, as previewStep reads it).
  const standInPm = personOf(people, p.slack.user)?.kind === PM_KIND;
  switch (step.do) {
    case 'changes':
      return needsChanges(issue, record, { ...step, by: step.standIn ? { user: p.slack.user, name: standInName, pm: standInPm } : null, press: pressOf(p) });
    case 'ignore':
      return `recorded only (#${issue.number}): ${step.why}`;
    case 'private':
      await postPrivately({ ...here, user: p.slack.user, text: step.text }, slackToken);
      return `#${issue.number}: told ${p.slack.user} privately "${step.text}"`;
    case 'reply':
      await postToSlack({ ...here, text: step.text }, slackToken);
      return `#${issue.number}: replied "${step.text}"`;
    case 'approve': {
      // #951: the one who pressed is named: the Requester, or the Project Manager pressing as themselves;
      // #953: or a stand-in, with the Requester they stand in for (decision 26).
      const name = step.standIn ? standInName : step.as.includes('requester') ? record.name : (personOf(people, p.slack.user)?.name ?? 'the Project Manager');
      // #1131: chesamel-records writes it; the `Policy check` trusts no other login's.
      await postRecord(step.pr, approvalRecord({ sha: step.sha, name, request: issue.number, as: step.as, ...(step.standIn ? { standInFor: record.name, ...(standInPm ? { standInPm: true } : {}) } : {}) }), pressOf(p));
      // #951: the thread hears what it still waits for, in plain words.
      const files = await all<ChangedFile>(`/pulls/${step.pr}/files`, 3000);
      const text = approvedText({
        name: record.name,
        requesterDone: !!pr?.approved || step.as.includes('requester'),
        pmDone: !pr?.needsPm || !!pr.pmApproved || step.as.includes('project-manager'),
        // #1046: their list waits for their own press, here or in #web-pm, until one is recorded.
        pmList: files.some(pmOnly) && !(pr?.pmApproved || step.as.includes('project-manager')),
        ...(step.standIn ? { standIn: standInName } : {}),
      });
      await postToSlack({ ...here, text }, slackToken);
      await rerunPolicy(step.pr);
      return `#${issue.number}: Approved in Slack by ${name}${step.standIn ? `, standing in for ${record.name}` : ''} (${step.as.join(' and ')}), pull request #${step.pr} at ${step.sha.slice(0, 7)}; the Policy check runs again`;
    }
  }
}

/** #950: the `Policy check` again, on main's code (policy.yml by workflow_dispatch, as review.yml's `policy` job starts it). */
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
 * #922 (ADR-0016 decision 12): the request's attachments, copied to the
 * `attachments` branch as `<request number>/<file name>` in one commit. One
 * over 25 MB is refused, and the thread is asked for a link; one that fails
 * is asked for again. The thread's replies are copied onto the request, where
 * its Role tickets' runs read them (#419). Never throws: a failure is listed.
 */
async function keepAttachments(n: number, files: string[], here: { channel: string; thread: string }): Promise<KeptAttachments> {
  const out: KeptAttachments = { kept: [], tooBig: [], failed: [] };
  if (!files.length) return out;
  const infos: { id: string; name: string; size: number; url: string }[] = [];
  for (const f of files) {
    try {
      infos.push(await fileInfo(f, slackToken));
    } catch (e) {
      out.failed.push(f);
      console.log(`::warning::#${n}: couldn't read Slack file ${f}: ${(e as Error).message}`);
    }
  }
  const plan = attachmentPlan(n, infos);
  out.tooBig = plan.tooBig.map((t) => t.name);
  const blobs: { path: string; mode: '100644'; type: 'blob'; sha: string }[] = [];
  const named: { name: string; url: string }[] = [];
  for (const c of plan.copy) {
    try {
      const bytes = await downloadFile(c.url, slackToken);
      const blob = await post<{ sha: string }>('/git/blobs', { content: Buffer.from(bytes).toString('base64'), encoding: 'base64' });
      blobs.push({ path: c.path, mode: '100644', type: 'blob', sha: blob.sha });
      named.push({ name: c.name, url: attachmentUrl(process.env.GITHUB_SERVER_URL ?? 'https://github.com', repo, c.path) });
    } catch (e) {
      out.failed.push(c.name);
      // #1182: the file's ID, never its name, in the public log.
      console.log(`::warning::#${n}: couldn't copy Slack file ${c.id}: ${(e as Error).message}`);
    }
  }
  if (blobs.length) {
    try {
      await pushAttachments(n, blobs);
      out.kept = named;
    } catch (e) {
      out.failed.push(...named.map((k) => k.name));
      console.log(`::warning::#${n}: couldn't push to ${ATTACHMENTS_BRANCH}: ${(e as Error).message}`);
    }
  }
  try {
    if (out.tooBig.length) await postToSlack({ ...here, text: tooBigText(out.tooBig) }, slackToken);
    if (out.failed.length) await postToSlack({ ...here, text: filesFailedText(out.failed.length) }, slackToken);
  } catch (e) {
    console.log(`::warning::#${n}: couldn't reply about the attachments: ${(e as Error).message}`);
  }
  return out;
}

/** The `attachments` branch's head, made the first time as an orphan with a README, so no Preview of `main` builds. */
async function attachmentsHead(): Promise<string> {
  const ref = `/git/ref/heads/${ATTACHMENTS_BRANCH}`;
  try {
    return (await api<{ object: { sha: string } }>(ref)).object.sha;
  } catch (e) {
    if ((e as HttpError).status !== 404) throw e;
  }
  const readme = "# Attachments\n\nSlack requests' attachments, one folder per request (`<request number>/<file name>`, ADR-0016 decision 12, #922). Written only by the dispatcher's `slack` job when a Request Summary is confirmed.\n";
  const tree = await post<{ sha: string }>('/git/trees', { tree: [{ path: 'README.md', mode: '100644', type: 'blob', content: readme }] });
  const commit = await post<{ sha: string }>('/git/commits', { message: `Start the attachments branch (#922) ${SKIP_PAGES}`, tree: tree.sha, parents: [] });
  await post('/git/refs', { ref: `refs/heads/${ATTACHMENTS_BRANCH}`, sha: commit.sha }).catch((err: HttpError) => {
    if (err.status !== 422) throw err; // another run made it first
  });
  return (await api<{ object: { sha: string } }>(ref)).object.sha;
}

/** One commit with the request's files; tried again when another run moved the branch at the same moment. */
async function pushAttachments(n: number, blobs: { path: string; mode: '100644'; type: 'blob'; sha: string }[]) {
  for (let attempt = 1; ; attempt++) {
    const head = await attachmentsHead();
    const base = await api<{ tree: { sha: string } }>(`/git/commits/${head}`);
    const tree = await post<{ sha: string }>('/git/trees', { base_tree: base.tree.sha, tree: blobs });
    const commit = await post<{ sha: string }>('/git/commits', { message: `Attachments of Slack request #${n} ${SKIP_PAGES}`, tree: tree.sha, parents: [head] });
    try {
      await post(`/git/refs/heads/${ATTACHMENTS_BRANCH}`, { sha: commit.sha }, 'PATCH');
      return console.log(`#${n}: pushed ${blobs.length} attachments to ${ATTACHMENTS_BRANCH}`);
    } catch (err) {
      if (attempt >= 5 || (err as HttpError).status !== 422) throw err;
      await new Promise((r) => setTimeout(r, attempt * 1500));
    }
  }
}

/**
 * Decision 13 and Q45: the Cancel request button, or a typed "cancel". The
 * request's tickets not yet started close as not planned; any already under
 * way (an open pull request included, #933) get `needs-human` and are put to
 * the Project Manager. The request closes as not planned when nothing is
 * under way; otherwise it stays open for the Project Manager.
 */
async function cancel(issue: Issue, record: RequestRecord, state: IntakeState | null, here: { channel: string; thread: string }, standIn: string | null, pm = false): Promise<string> {
  const n = issue.number;
  const children = await all<Issue>(`/issues/${n}/sub_issues`, 100);
  // #933: a ticket with an open pull request has started too (decision 33).
  const withPr = ticketsWithOpenPulls(await all<{ number: number; body: string | null; head: { ref: string } }>('/pulls?state=open', 1000));
  const plan = cancelPlan(children.map((c) => ({ number: c.number, open: c.state === 'open', labels: labels(c), openPr: withPr.has(c.number) })));
  // #923 (decision 26): a stand-in is named, with the Requester they stand in for.
  const by = standIn ? `${standIn}, standing in for ${record.name},` : record.name;
  const who = standIn ? { by: standIn, for: record.name } : { by: record.name };
  // #922: the state first, so status.yml's progress reply never follows the `needs-human` below.
  await post(`/issues/${n}`, { body: withState(issue.body ?? '', { n: state?.n ?? 0, items: state?.items ?? [], stage: 'cancelled', ...carried(state), ...who }) }, 'PATCH');
  for (const c of plan.close) {
    await comment(c, `Cancelled by ${by} in Slack (request #${n}) before it started, so it closes (ADR-0016 decision 13).`);
    await post(`/issues/${c}`, { state: 'closed', state_reason: 'not_planned' }, 'PATCH');
  }
  for (const c of plan.toPM) {
    await post(`/issues/${c}/labels`, { labels: [NEEDS_HUMAN] });
    await comment(c, `@${PROJECT_MANAGER}, ${by} cancelled request #${n} in Slack, but this ticket had already started, so it is put to you (ADR-0016 decision 13): close it, or take \`${NEEDS_HUMAN}\` off to carry on.`);
  }
  const list = (xs: number[]) => xs.map((x) => `#${x}`).join(', ');
  await comment(
    n,
    `<!-- slack: cancelled -->\nCancelled by ${by} in Slack (ADR-0016 decision 13${standIn ? (pm ? ', and decision 32: the Project Manager may stand in at any time' : ', and decision 26: the 24-hour reminder went unanswered') : ''}).${plan.close.length ? ` Closed before they started: ${list(plan.close)}.` : ''}${plan.toPM.length ? `\n\n@${PROJECT_MANAGER}, already under way, so put to you with \`${NEEDS_HUMAN}\`: ${list(plan.toPM)}. This request stays open until you decide.` : ''}`,
  );
  if (!plan.toPM.length) await post(`/issues/${n}`, { state: 'closed', state_reason: 'not_planned' }, 'PATCH');
  // #932: the cancelled summary's buttons come off (the new state, built from carried(), already forgets them).
  await takeButtonsOff({ channel: record.channel, issue: n, state, token: slackToken });
  await postToSlack({ ...here, text: cancelReply(plan.toPM.length, standIn ? { by: standIn, for: record.name } : null) }, slackToken);
  return `#${n}: cancelled (closed ${plan.close.length}, put ${plan.toPM.length} to the Project Manager)`;
}

/**
 * #968 (ADR-0016 decision 40, Q42): an edit or a deletion of the message a
 * request was first posted as (slack-edits.ts). Replies go to the request's
 * thread as it is now (after any move, #920).
 */
async function changed(p: SlackPayload): Promise<string> {
  if (!isRequestChannel(parseChannels(readFileSync('.github/policy/channels.json', 'utf8')), p.slack.channel)) return `recorded only: a message ${p.slack.change} outside the Request Channels`;
  // #929: the open records first, then the closed ones (findRecord), never every record of any state.
  const isThis = (i: Issue) => sameMessage(parseRequest(i.body), p.slack.channel, p.slack.thread);
  const find = () => findRecord(p.slack.thread, isThis, isThis);
  // A message posted and deleted (or edited) at once: its own `slack` run may still be opening the request.
  let issue = await find();
  for (let look = 1; !issue && look <= CHANGE_LOOKS; look++) {
    await new Promise((r) => setTimeout(r, CHANGE_WAIT_MS));
    issue = await find();
  }
  if (!issue) return `recorded only: no Slack request was first posted as this message (${p.slack.change})`;
  const n = issue.number;
  const record = parseRequest(issue.body)!;
  const here = { channel: record.channel, thread: record.thread };
  const state = parseState(issue.body);
  const where = { open: issue.state === 'open', reason: issue.state_reason, state };
  if (p.slack.change === 'edited') {
    const own = (await all<{ user: { login: string } | null; body: string | null }>(`/issues/${n}/comments`, 1000)).filter((c) => c.user?.login === BOT).map((c) => c.body ?? '');
    const step = editStep({ ...where, botComments: own, user: p.slack.user, requester: record.user });
    if (step.do === 'ignore') return `recorded only (#${n}): an edit, ${step.why}`;
    // The mark first, so a second edit never asks twice.
    await comment(n, `${EDIT_ASKED_MARK}
${record.name} edited the request's first message in Slack; edits aren't read, so the thread was asked for the change as a reply (ADR-0016 decisions 13 and 40).`);
    await postToSlack({ ...here, text: step.text }, slackToken);
    return `#${n}: an edit; asked for the change as a reply`;
  }
  const step = deleteStep({ ...where, words: record.words, name: record.name });
  if (step.do === 'ignore') return `recorded only (#${n}): a deletion, ${step.why}`;
  // Q42: the words leave the issue first, whatever happens next.
  const scrubbed = withoutWords(issue.body, record.name)!;
  let body = scrubbed.body;
  if (step.do === 'cancel') body = withState(body, { n: state?.n ?? 0, items: state?.items ?? [], ...carried(state), stage: 'cancelled', by: record.name });
  await post(`/issues/${n}`, { title: scrubbed.title, body }, 'PATCH');
  const said = `${DELETED_MARK}
The request's first message was deleted in Slack, so its words are removed from this issue (Q42).`;
  if (step.do === 'scrub') {
    await comment(n, `${said} It was already cancelled or closed, so nothing else changes.`);
    return `#${n}: a deletion; words removed (already cancelled or closed)`;
  }
  if (step.do === 'cancel') {
    await comment(n, `${said} That's everything, start had never been pressed, so no work had started: cancelled (ADR-0016 decision 40).`);
    await post(`/issues/${n}`, { state: 'closed', state_reason: 'not_planned' }, 'PATCH');
    await postToSlack({ ...here, text: DELETED_REPLY }, slackToken);
    return `#${n}: a deletion before it was confirmed; cancelled`;
  }
  await comment(
    n,
    `${said}\n\n@${PROJECT_MANAGER}, That's everything, start had already been pressed${issue.state === 'open' ? '' : ' and its work is live'}, so it is put to you (ADR-0016 decision 40): its Role tickets may still quote the words. Close or carry on, then take \`${NEEDS_HUMAN}\` off.`,
  );
  await post(`/issues/${n}/labels`, { labels: [NEEDS_HUMAN] });
  // status.yml's progress reply tells an open request's thread; a closed one's is told here.
  if (issue.state !== 'open') await postToSlack({ ...here, text: progressText('needs-human', null) }, slackToken);
  return `#${n}: a deletion after it was confirmed; put to the Project Manager`;
}

/**
 * #944 (the Project Manager's answer, Q8 on ADR-0016 PR #959): Cancel request,
 * or a typed "cancel", on a late change still being settled drops only the
 * change (slack-remind.ts cancelStep and dropLate), as the 5-day drop does:
 * the request is confirmed again with the summary confirmed before it, its
 * Role tickets carry on, a question the change asked stops waiting, and a
 * request reopened for the change with every Role ticket closed closes again.
 */
async function cancelChange(issue: Issue, record: RequestRecord, state: IntakeState, here: { channel: string; thread: string }, standIn: string | null, pm = false): Promise<string> {
  const n = issue.number;
  await post(`/issues/${n}`, { body: withState(issue.body ?? '', dropLate(state)) }, 'PATCH');
  if (labels(issue).includes(NEEDS_INFO)) await removeLabel(n, NEEDS_INFO);
  await comment(n, cancelledChangeComment(state.n, state.prior!.n, standIn ?? record.name, standIn ? record.name : null, state.stage === 'pm-question' ? PROJECT_MANAGER : null, standIn ? standInWhy(pm, 'summary') : undefined));
  const children = await all<Issue>(`/issues/${n}/sub_issues`, 100);
  if (children.length && children.every((c) => c.state !== 'open')) await post(`/issues/${n}`, { state: 'closed', state_reason: 'completed' }, 'PATCH');
  // #945: a whole-request check the change held back runs now, without it.
  await startOwedCheck(n, 'its late change was cancelled');
  // #932: the dropped change's summary buttons come off (dropLate() already forgets them).
  await takeButtonsOff({ channel: record.channel, issue: n, state, token: slackToken });
  await postToSlack({ ...here, text: cancelledChangeReply(standIn ? { by: standIn, for: record.name } : null) }, slackToken);
  return `#${n}: cancelled late Request Summary ${state.n}; only the change is dropped, back to ${state.prior!.n} (#944)`;
}

const problem = slackPayloadProblem(event.client_payload, event.sender?.login);
if (problem) {
  summary(`## Slack message (#863)\n\nIgnored: ${problem}`);
} else {
  const p = event.client_payload as SlackPayload;
  const channels = parseChannels(readFileSync('.github/policy/channels.json', 'utf8'));
  // #1297: the Slack self-test's channel before anything else: one fixed reply, nothing more.
  // #865: #web-pm is the Project Manager's channel, never a request's, so it is
  // routed next; #968's edits and deletions only ever concern a request.
  const step = receiveRoute(p, channels);
  let outcome: string | undefined;
  if (step === 'self-test') outcome = await answerSelfTest(p, (m) => postToSlack(m, slackToken));
  if (step === 'web-pm') outcome = await webPm(p);
  if (step === 'changed') outcome = await changed(p);
  if (step === 'intake') outcome = await intake(p);
  if (step === 'received') {
    const reply = receivedReply(p);
    if (reply) await postToSlack(reply, slackToken);
  }
  if (step === 'record') outcome = await thread(p);
  summary(slackSummary(p, outcome));
}
