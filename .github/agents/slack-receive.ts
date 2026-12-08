// dispatcher.yml's `slack` job (#863, #920, #921): one `repository_dispatch` kind
// `slack` from the Worker. Checks who sent it and its shape again
// (slack-rules.ts), records it in the run summary, then (slack-intake.ts):
//
// - a new top-level message in a Request Channel (channels.json) from someone
//   in people.json: opens one `slack-request` issue as chesamel-bot, with the
//   marker, the first name and the words (Q1 on #18), unless that message
//   already has one, and sends kind `request` for it, so the dispatcher's
//   `event` job starts the Coordinator's `intake`. No reply here: the
//   Coordinator's judgement replies (not a request, taken in, or moved);
// - a new top-level message anywhere else (#web-pm, #865): "Received" in its
//   thread, as before;
// - a thread reply or a button click (#921, slack-summary.ts threadStep): on
//   the open request whose thread it is, from its Requester only: Confirm,
//   Change something, Cancel request or a typed "cancel" are done here, with
//   no model; any other reply is copied onto the issue (Q2 on #18), and an
//   answer to the Requester's question, or to Change something, sends kind
//   `slack-restart`, so the Coordinator's intake runs again. Anyone else's,
//   or a thread with no open request, is recorded only (#923 and #924 add
//   stand-ins and others' additions).
//
//   GITHUB_EVENT_PATH=event.json GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/repo SLACK_BOT_TOKEN=… node .github/agents/slack-receive.ts

import { appendFileSync, readFileSync } from 'node:fs';
import { BOT, NEEDS_HUMAN, PROJECT_MANAGER, SLACK_REQUEST } from './engine.ts';
import { postToSlack } from './slack.ts';
import { receivedReply, slackPayloadProblem, slackSummary, type SlackPayload } from './slack-rules.ts';
import { parseChannels, parsePeople, parseRequest, personOf, requestBody, requestTitle, sameMessage, sameThread, slackStep, type RequestRecord } from './slack-intake.ts';
import { REPLY, cancelPlan, cancelledText, parseState, replyComment, threadStep, withState, type IntakeState } from './slack-summary.ts';
import { all, dispatch, labels, post, type Issue } from './github.ts';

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
  const records = await all<Issue>(`/issues?state=all&labels=${SLACK_REQUEST}`, 1000);
  const known = records.find((i) => !i.pull_request && i.user?.login === BOT && sameMessage(parseRequest(i.body), p.slack.channel, p.slack.thread));
  if (known) return `nothing: this message is already #${known.number}`;
  const channels = parseChannels(readFileSync('.github/policy/channels.json', 'utf8'));
  const words = p.message.replace(/\r\n/g, '\n');
  const record = { channel: p.slack.channel, thread: p.slack.thread, user: person.slack, name: person.name, files: p.slack.files, first: { channel: p.slack.channel, thread: p.slack.thread }, words };
  const issue = await post<Issue>('/issues', { title: requestTitle(record), body: requestBody(record, channels), labels: [SLACK_REQUEST] });
  await dispatch({ kind: 'request', ticket: issue.number, actor: BOT, message: `#${issue.number}: a Slack request (#920)` });
  return `opened #${issue.number} (\`${SLACK_REQUEST}\`) and asked for the Coordinator's intake`;
}

/** #921: a thread reply or a button click, on the open request whose thread it is. */
async function thread(p: SlackPayload): Promise<string> {
  const open = await all<Issue>(`/issues?state=open&labels=${SLACK_REQUEST}`, 1000);
  const issue = open.find((i) => !i.pull_request && i.user?.login === BOT && sameThread(parseRequest(i.body), p.slack.channel, p.slack.thread));
  if (!issue) return 'recorded only: no open Slack request lives in this thread';
  const record = parseRequest(issue.body)!;
  // Q1 on #18: a record counts only for someone in people.json.
  if (!personOf(parsePeople(readFileSync('.github/policy/people.json', 'utf8')), record.user)) return `recorded only: #${issue.number}'s Requester isn't in people.json`;
  const state = parseState(issue.body);
  const step = threadStep({ issue: issue.number, open: true, requester: record.user, user: p.slack.user, state, labels: labels(issue), text: p.message, action: p.slack.action });
  const here = { channel: record.channel, thread: record.thread };
  const n = issue.number;
  const body = issue.body ?? '';
  switch (step.do) {
    case 'ignore':
      return `recorded only (#${n}): ${step.why}`;
    case 'reply':
      await postToSlack({ ...here, text: step.text }, slackToken);
      return `#${n}: replied "${step.text}"`;
    case 'copy': {
      await comment(n, replyComment(record.name, p.message));
      if (step.reply) await postToSlack({ ...here, text: step.reply }, slackToken);
      if (step.restart) await dispatch({ kind: 'slack-restart', ticket: n, actor: BOT, message: `#${n}: the Requester answered in Slack (#921)` });
      return `#${n}: copied the Requester's reply onto the issue${step.restart ? ' and restarted its intake (slack-restart)' : ''}${step.reply ? `, replied "${step.reply}"` : ''}`;
    }
    case 'confirm': {
      await post(`/issues/${n}`, { body: withState(body, { ...state!, stage: 'confirmed', by: record.name }) }, 'PATCH');
      await comment(n, `<!-- slack: confirmed -->\nRequest Summary ${step.n} confirmed by ${record.name} with the Confirm button in Slack (ADR-0016 decisions 19 and 21). It is in this issue's body, and wins where it differs from the original words.`);
      await postToSlack({ ...here, text: REPLY.confirmed }, slackToken);
      return `#${n}: Request Summary ${step.n} confirmed`;
    }
    case 'change': {
      await post(`/issues/${n}`, { body: withState(body, { ...state!, stage: 'change' }) }, 'PATCH');
      await comment(n, `<!-- slack: change -->\n${record.name} pressed Change something on Request Summary ${step.n}. Their next reply in the thread restarts the Coordinator for a revised summary (ADR-0016 decision 20).`);
      await postToSlack({ ...here, text: REPLY.changeAsk }, slackToken);
      return `#${n}: Change something on Request Summary ${step.n}`;
    }
    case 'cancel':
      return cancel(issue, record, state, here);
  }
}

/**
 * Decision 13 and Q45: the Cancel request button, or a typed "cancel". The
 * request's tickets not yet started close as not planned; any already under
 * way get `needs-human` and are put to the Project Manager. The request
 * closes as not planned when nothing is under way; otherwise it stays open
 * for the Project Manager.
 */
async function cancel(issue: Issue, record: RequestRecord, state: IntakeState | null, here: { channel: string; thread: string }): Promise<string> {
  const n = issue.number;
  const children = await all<Issue>(`/issues/${n}/sub_issues`, 100);
  const plan = cancelPlan(children.map((c) => ({ number: c.number, open: c.state === 'open', labels: labels(c) })));
  for (const c of plan.close) {
    await comment(c, `Cancelled by ${record.name} in Slack (request #${n}) before it started, so it closes (ADR-0016 decision 13).`);
    await post(`/issues/${c}`, { state: 'closed', state_reason: 'not_planned' }, 'PATCH');
  }
  for (const c of plan.toPM) {
    await post(`/issues/${c}/labels`, { labels: [NEEDS_HUMAN] });
    await comment(c, `@${PROJECT_MANAGER}, ${record.name} cancelled request #${n} in Slack, but this ticket had already started, so it is put to you (ADR-0016 decision 13): close it, or take \`${NEEDS_HUMAN}\` off to carry on.`);
  }
  await post(`/issues/${n}`, { body: withState(issue.body ?? '', { n: state?.n ?? 0, items: state?.items ?? [], stage: 'cancelled', by: record.name }) }, 'PATCH');
  const list = (xs: number[]) => xs.map((x) => `#${x}`).join(', ');
  await comment(
    n,
    `<!-- slack: cancelled -->\nCancelled by ${record.name} in Slack (ADR-0016 decision 13).${plan.close.length ? ` Closed before they started: ${list(plan.close)}.` : ''}${plan.toPM.length ? `\n\n@${PROJECT_MANAGER}, already under way, so put to you with \`${NEEDS_HUMAN}\`: ${list(plan.toPM)}. This request stays open until you decide.` : ''}`,
  );
  if (!plan.toPM.length) await post(`/issues/${n}`, { state: 'closed', state_reason: 'not_planned' }, 'PATCH');
  await postToSlack({ ...here, text: plan.toPM.length ? cancelledText(plan.toPM.length) : REPLY.cancelled }, slackToken);
  return `#${n}: cancelled (closed ${plan.close.length}, put ${plan.toPM.length} to the Project Manager)`;
}

const problem = slackPayloadProblem(event.client_payload, event.sender?.login);
if (problem) {
  summary(`## Slack message (#863)\n\nIgnored: ${problem}`);
} else {
  const p = event.client_payload as SlackPayload;
  const step = slackStep(p, parseChannels(readFileSync('.github/policy/channels.json', 'utf8')));
  let outcome: string | undefined;
  if (step === 'intake') outcome = await intake(p);
  if (step === 'received') {
    const reply = receivedReply(p);
    if (reply) await postToSlack(reply, slackToken);
  }
  if (step === 'record') outcome = await thread(p);
  summary(slackSummary(p, outcome));
}
