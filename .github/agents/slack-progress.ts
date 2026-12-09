// status.yml's `slack-progress` job (#922, part (c) of #18): when
// `needs-info` or `needs-human` is added to a Slack request's Role ticket (or
// `needs-human` to the request itself), one short reply in the request's
// Slack thread. The rules are progressStep() in slack-split.ts; this script
// only reads GitHub (the job's own token, Issues read) and posts with
// SLACK_BOT_TOKEN. A Slack error is a warning, never a failed run.
//
// #936 (Q5 on #936, decision 14 on #18): a Role ticket's `needs-info` whose
// stop comment is a question for the Requester (audience.ts
// requesterQuestion) asks that question in the thread, word for word; the
// Requester's reply there answers it (slack-receive.ts). Any other question
// still says it waits for the Project Manager.
//
//   GITHUB_EVENT_PATH=event.json GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/repo SLACK_BOT_TOKEN=… node .github/agents/slack-progress.ts

import { appendFileSync, readFileSync } from 'node:fs';
import { BOT, SLACK_REQUEST } from './engine.ts';
import { postToSlack } from './slack.ts';
import { progressStep } from './slack-split.ts';
import { RECORDS_LOGIN } from './slack-approved.ts';
import { pendingRequesterQuestion } from './audience-github.ts';
import { HttpError, all, api, labels, type Issue } from './github.ts';

const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH ?? '', 'utf8')) as { label?: { name?: string }; issue?: { number?: number } };
const say = (text: string) => {
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
};

const n = Number(event.issue?.number);
const label = event.label?.name ?? '';
if (!n) throw new Error('No issue in the event');

const issue = await api<Issue>(`/issues/${n}`);
const own = labels(issue).includes(SLACK_REQUEST);
const parent = own
  ? null
  : await api<Issue>(`/issues/${n}/parent`).catch((e: HttpError) => {
      if (e.status === 404) return null; // no parent
      throw e;
    });
const view = (i: Issue) => ({ number: i.number, title: i.title, labels: labels(i), author: i.user?.login ?? '', body: i.body, open: i.state === 'open' });
// Only the Role ticket's comments matter (the go-ahead's marker), and only when its parent is a Slack request;
// #952: and the request's own on `needs-human` (its second Needs changes, already told in the thread),
// whose press is chesamel-records' record since #1131, so the request's own read both logins, in order.
const writers = own ? [BOT, RECORDS_LOGIN] : [BOT];
const botComments =
  (!own && parent && labels(parent).includes(SLACK_REQUEST)) || (own && label === 'needs-human')
    ? (await all<{ user: { login: string } | null; body: string }>(`/issues/${n}/comments`, 1000)).filter((c) => writers.includes(c.user?.login ?? '')).map((c) => c.body)
    : [];
// #936 (Q5 on #936): a Slack Role ticket's question for its Requester is asked in the thread. A Role labels
// first and comments after, so this waits up to 3 minutes for the stop comment; with none, the Project Manager's line.
const WAIT_MS = 30_000;
const WAITS = 6; // 6 × 30 seconds
let question: string | null = null;
if (!own && label === 'needs-info' && parent && labels(parent).includes(SLACK_REQUEST)) {
  for (let i = 0; ; i++) {
    const q = await pendingRequesterQuestion(n, 0);
    if (q !== undefined) question = q;
    if (q !== undefined || i === WAITS) break;
    await new Promise((r) => setTimeout(r, WAIT_MS));
  }
}
const step = progressStep({ label, issue: view(issue), parent: parent ? view(parent) : null, botComments, requesterQuestion: question });
if (step.do === 'skip') {
  say(`#${n} (${label}): nothing posted: ${step.why}`);
} else {
  try {
    await postToSlack({ channel: step.record.channel, thread: step.record.thread, text: step.text }, process.env.SLACK_BOT_TOKEN ?? '');
    say(`#${n} (${label}): told request #${step.request}'s thread: "${step.text}"`);
  } catch (e) {
    say(`::warning::#${n} (${label}): couldn't reply in request #${step.request}'s thread: ${e instanceof Error ? e.message : String(e)}`);
  }
}
