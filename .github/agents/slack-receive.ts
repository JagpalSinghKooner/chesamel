// dispatcher.yml's `slack` job (#863): one `repository_dispatch` kind
// `slack` from the Worker. Checks who sent it and its shape again
// (slack-rules.ts), records it in the run summary and, for a new request,
// posts "Received" in its thread with SLACK_BOT_TOKEN (slack.ts). Nothing
// else: #18 replaces this with intake.
//
//   GITHUB_EVENT_PATH=event.json SLACK_BOT_TOKEN=… node .github/agents/slack-receive.ts

import { appendFileSync, readFileSync } from 'node:fs';
import { postToSlack } from './slack.ts';
import { receivedReply, slackPayloadProblem, slackSummary, type SlackPayload } from './slack-rules.ts';

const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH ?? '', 'utf8')) as { client_payload?: unknown; sender?: { login?: string } };
const summary = (text: string) => {
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
};

const problem = slackPayloadProblem(event.client_payload, event.sender?.login);
if (problem) {
  summary(`## Slack message (#863)\n\nIgnored: ${problem}`);
} else {
  const p = event.client_payload as SlackPayload;
  summary(slackSummary(p));
  const reply = receivedReply(p);
  if (reply) await postToSlack(reply, process.env.SLACK_BOT_TOKEN ?? '');
}
