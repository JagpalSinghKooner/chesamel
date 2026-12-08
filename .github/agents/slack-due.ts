// Slack intake (d) (#923, ADR-0016 decision 22, Q3 on #18): the due check,
// run on every dispatcher run (dispatcher.yml `slack-due`) and every
// Coordinator watch (role-coordinator.yml `slack-due`), with no `cron:` line.
// Both jobs share one `slack-due` concurrency group, so two runs never send
// the same reminder. For every open `slack-request` record chesamel-bot wrote
// whose Requester is in people.json, it applies dueStep() (slack-remind.ts):
//
// - `remind`: the state's `reminded` is written first (so a failed Slack call
//   never loops into a second reminder), then the thread gets the reminder
//   with the same three buttons, and the record a comment;
// - `close`: the state becomes `expired`, the thread is told they can post
//   again, the record gets a comment and closes as not planned.
// - `drop` (#924): a late change's summary had no answer for 5 days: only the
//   change is dropped, the summary confirmed before it is kept, the thread is
//   told, and a request reopened for it with every Role ticket closed closes
//   again as completed.
//
// A Slack error is a warning, never a failure: the record is already right.
//
//   GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/repo SLACK_BOT_TOKEN=… node .github/agents/slack-due.ts

import { appendFileSync, readFileSync } from 'node:fs';
import { BOT, SLACK_REQUEST } from './engine.ts';
import { postToSlack } from './slack.ts';
import { parsePeople, parseRequest, personOf } from './slack-intake.ts';
import { parseState, withState } from './slack-summary.ts';
import { CLOSED_TEXT, DROPPED_TEXT, dropLate, droppedComment, dueStep, expiredComment, reminderMessage, remindedComment } from './slack-remind.ts';
import { all, post, type Issue } from './github.ts';

const slackToken = process.env.SLACK_BOT_TOKEN ?? '';
const now = new Date();
const lines: string[] = [];
const say = (s: string) => {
  console.log(s);
  lines.push(`- ${s}`);
};

const people = parsePeople(readFileSync('.github/policy/people.json', 'utf8'));
const open = await all<Issue>(`/issues?state=open&labels=${SLACK_REQUEST}`, 1000);

for (const issue of open) {
  if (issue.pull_request || issue.user?.login !== BOT) continue;
  const record = parseRequest(issue.body);
  if (!record || !personOf(people, record.user)) continue;
  const state = parseState(issue.body);
  const step = dueStep(state, now);
  const n = issue.number;
  const here = { channel: record.channel, thread: record.thread };
  if (step.do === 'none') continue;
  if (step.do === 'remind') {
    await post(`/issues/${n}`, { body: withState(issue.body ?? '', { ...state!, reminded: now.toISOString() }) }, 'PATCH');
    try {
      await postToSlack({ ...here, ...reminderMessage(n, state!.n, state!.items) }, slackToken);
    } catch (e) {
      console.log(`::warning::#${n}: the reminder couldn't be posted in Slack: ${(e as Error).message}`);
    }
    await post(`/issues/${n}/comments`, { body: remindedComment(state!.n) });
    say(`#${n}: reminded on Request Summary ${state!.n}`);
    continue;
  }
  if (step.do === 'drop') {
    // #924: a late change unanswered for 5 days is dropped; the request and its Role tickets carry on.
    await post(`/issues/${n}`, { body: withState(issue.body ?? '', dropLate(state!)) }, 'PATCH');
    try {
      await postToSlack({ ...here, text: DROPPED_TEXT }, slackToken);
    } catch (e) {
      console.log(`::warning::#${n}: the dropped note couldn't be posted in Slack: ${(e as Error).message}`);
    }
    await post(`/issues/${n}/comments`, { body: droppedComment(state!.n, state!.prior!.n) });
    // Reopened for the change after its work was live: every Role ticket is closed, so it closes again.
    const children = await all<Issue>(`/issues/${n}/sub_issues`, 100);
    if (children.length && children.every((c) => c.state !== 'open')) await post(`/issues/${n}`, { state: 'closed', state_reason: 'completed' }, 'PATCH');
    say(`#${n}: dropped late Request Summary ${state!.n} after 5 days with no answer, back to ${state!.prior!.n}`);
    continue;
  }
  await post(`/issues/${n}`, { body: withState(issue.body ?? '', { ...state!, stage: 'expired' }) }, 'PATCH');
  try {
    await postToSlack({ ...here, text: CLOSED_TEXT }, slackToken);
  } catch (e) {
    console.log(`::warning::#${n}: the close note couldn't be posted in Slack: ${(e as Error).message}`);
  }
  await post(`/issues/${n}/comments`, { body: expiredComment(state!.n) });
  await post(`/issues/${n}`, { state: 'closed', state_reason: 'not_planned' }, 'PATCH');
  say(`#${n}: closed after 5 days with no answer on Request Summary ${state!.n}`);
}

const summary = `## Slack requests due a reminder or a close (#923)\n\n${open.length} open \`${SLACK_REQUEST}\` records checked.\n\n${lines.length ? lines.join('\n') : 'Nothing due.'}\n`;
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
