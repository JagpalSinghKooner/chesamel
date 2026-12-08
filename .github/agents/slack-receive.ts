// dispatcher.yml's `slack` job (#863, #920): one `repository_dispatch` kind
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
// - a thread reply or a button click: recorded only, for #921 and #923.
//
//   GITHUB_EVENT_PATH=event.json GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/repo SLACK_BOT_TOKEN=… node .github/agents/slack-receive.ts

import { appendFileSync, readFileSync } from 'node:fs';
import { BOT, SLACK_REQUEST } from './engine.ts';
import { postToSlack } from './slack.ts';
import { receivedReply, slackPayloadProblem, slackSummary, type SlackPayload } from './slack-rules.ts';
import { parseChannels, parsePeople, parseRequest, personOf, requestBody, requestTitle, sameMessage, slackStep } from './slack-intake.ts';
import { all, dispatch, post, type Issue } from './github.ts';

const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH ?? '', 'utf8')) as { client_payload?: unknown; sender?: { login?: string } };
const summary = (text: string) => {
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
};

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
    if (reply) await postToSlack(reply, process.env.SLACK_BOT_TOKEN ?? '');
  }
  if (step === 'record') outcome = 'recorded only (a reply or a button: #921 and #923 act on them)';
  summary(slackSummary(p, outcome));
}
