// The Diary workflow's script (.github/workflows/diary.yml, #25). It reads the
// event GitHub wrote, checks again who it came from, and writes at most one
// entry per piece of Feedback:
//
// - issue_comment: the Project Manager's comment on a ticket with one `role:`
//   label, or on that ticket's pull request (Q3), except an answer posted
//   while the ticket carried `needs-info` (2 Dec 2026, #81).
// - issues (opened): a Coordinator send-back, a ticket chesamel-bot opened
//   with one `Sent back: #<n>` line (Q2). The entry goes to ticket #<n>'s Role.
// - issue_comment (#950, #952): chesamel-bot's Coordinator send-back, or its
//   copy of a Slack Requester's Needs changes reply, on a Slack request's pull
//   request. The entry goes to the pull request's ticket's Role.
// - workflow_run of "Diary relay": the Project Manager reviewed a pull
//   request. The relay's run is only a wake-up; this sweeps the pull
//   request's reviews and inline comments through the API, so nothing in the
//   relay's run is trusted, and anything already written is skipped.
//
// Reviewer send-backs are written by verdict.ts, in the review workflow.

import { readFileSync } from 'node:fs';
import { BOT, ticketOf } from './engine.ts';
import { changesFeedback, changesSha, sendBackFeedback, sendBackSha } from './slack-approval.ts';
import { RECORDS_LOGIN } from './slack-approved.ts';
import { all, api, labels, type Issue } from './github.ts';
import { answersQuestion, diaryRole, pmFeedback, sentBackFeedback, sentBackOf, type Entry } from './diary-rules.ts';
import { prOfTicket, writeEntry } from './diary.ts';

const eventName = process.env.GITHUB_EVENT_NAME ?? '';
const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH ?? '', 'utf8'));

type Pull = { number: number; body: string | null; head: { ref: string } };

/** The Role that did the work on a ticket, or null (no single `role:` label: nothing is written). */
async function roleOfTicket(ticket: number): Promise<string | null> {
  const issue = await api<Issue>(`/issues/${ticket}`);
  if (issue.pull_request) return null;
  return diaryRole(labels(issue));
}

async function record(e: Omit<Entry, 'role'>) {
  const role = await roleOfTicket(e.ticket);
  if (!role) return console.log(`#${e.ticket} has no single role: label, so ${e.id} is no Role's Feedback`);
  await writeEntry({ ...e, role });
}

/**
 * #950 (Q2 on #950): the Coordinator's check of a Slack request's pull request
 * sent it back, a chesamel-bot comment on the pull request opening with its
 * marker. The entry goes to the pull request's ticket's Role, as a
 * `coordinator-send-back`, with the Coordinator's findings.
 */
async function fromPrSendBack(): Promise<boolean> {
  const c = event.comment as { id: number; user: { login: string }; body: string; html_url: string; created_at: string };
  const issue = event.issue as { number: number; pull_request?: unknown };
  if (c.user?.login !== BOT || !issue.pull_request || !sendBackSha(c.body)) return false;
  const pull = await api<Pull>(`/pulls/${issue.number}`);
  const ticket = ticketOf(pull.body, pull.head.ref);
  if (!ticket) {
    console.log(`Pull request #${issue.number} names no ticket`);
    return true;
  }
  await record({
    kind: 'coordinator-send-back',
    ticket,
    pr: issue.number,
    source: c.html_url,
    author: c.user.login,
    date: c.created_at,
    id: `c${c.id}`,
    feedback: `The Coordinator's check of pull request #${issue.number} against its Slack request sent it back (#950).\n\n${sendBackFeedback(c.body)}`,
  });
  return true;
}

/**
 * #952 (Q3 on #19): the Requester's reply to Needs changes on a Slack
 * request's pull request, a chesamel-records comment (#1131) on the pull request opening
 * with its marker. The entry goes to the pull request's ticket's Role.
 */
async function fromNeedsChanges(): Promise<boolean> {
  const c = event.comment as { id: number; user: { login: string }; body: string; html_url: string; created_at: string };
  const issue = event.issue as { number: number; pull_request?: unknown };
  // #1131: the reply is chesamel-records' record; chesamel-bot's copy is no Feedback.
  if (c.user?.login !== RECORDS_LOGIN || !issue.pull_request || !changesSha(c.body)) return false;
  const pull = await api<Pull>(`/pulls/${issue.number}`);
  const ticket = ticketOf(pull.body, pull.head.ref);
  if (!ticket) {
    console.log(`Pull request #${issue.number} names no ticket`);
    return true;
  }
  await record({
    kind: 'requester-needs-changes',
    ticket,
    pr: issue.number,
    source: c.html_url,
    author: c.user.login,
    date: c.created_at,
    id: `c${c.id}`,
    feedback: `The Requester pressed Needs changes on pull request #${issue.number}'s Preview in Slack (#952).\n\n${changesFeedback(c.body)}`,
  });
  return true;
}

async function fromComment() {
  if (await fromPrSendBack()) return;
  if (await fromNeedsChanges()) return;
  const c = event.comment as { id: number; user: { login: string }; body: string; html_url: string; created_at: string };
  const feedback = pmFeedback(event.sender?.login === c.user?.login ? c.user?.login : null, c.body);
  if (!feedback) return console.log('Not a non-empty comment from the Project Manager’s own account');
  const issue = event.issue as { number: number; pull_request?: unknown; labels?: { name: string }[] };
  // The labels GitHub sent are the ones the ticket carried when the comment was posted.
  if (!issue.pull_request && answersQuestion((issue.labels ?? []).map((l) => l.name))) return console.log(`#${issue.number} carried needs-info: an answer to a question, not Feedback`);
  let ticket: number | null = issue.number;
  let pr: number | null;
  if (issue.pull_request) {
    const pull = await api<Pull>(`/pulls/${issue.number}`);
    ticket = ticketOf(pull.body, pull.head.ref);
    pr = issue.number;
  } else {
    pr = await prOfTicket(issue.number);
  }
  if (!ticket) return console.log(`Pull request #${issue.number} names no ticket`);
  await record({ kind: 'pm-comment', ticket, pr, source: c.html_url, author: c.user.login, date: c.created_at, id: `c${c.id}`, feedback });
}

async function fromSendBack() {
  const issue = event.issue as { number: number; user: { login: string }; body: string | null; html_url: string; created_at: string };
  const child = sentBackOf(issue.user?.login, issue.body);
  if (!child) return console.log(`#${issue.number} is not a Coordinator send-back (one "Sent back: #<n>" line, opened by chesamel-bot)`);
  const pr = await prOfTicket(child);
  await record({
    kind: 'coordinator-send-back',
    ticket: child,
    pr,
    source: issue.html_url,
    author: issue.user.login,
    date: issue.created_at,
    id: `i${issue.number}`,
    feedback: `The Coordinator's whole-request check sent this work back as #${issue.number}.\n\n${sentBackFeedback(issue.body)}`,
  });
}

async function fromReviews() {
  const run = event.workflow_run as { conclusion: string; pull_requests?: { number: number }[] };
  const number = run.pull_requests?.[0]?.number;
  if (run.conclusion !== 'success' || !number) return console.log('The relay run names no pull request');
  const pull = await api<Pull>(`/pulls/${number}`);
  const ticket = ticketOf(pull.body, pull.head.ref);
  if (!ticket) return console.log(`Pull request #${number} names no ticket`);
  const reviews = await all<{ id: number; user: { login: string } | null; body: string | null; html_url: string; submitted_at: string | null; state: string }>(`/pulls/${number}/reviews`, 500);
  for (const r of reviews) {
    const feedback = pmFeedback(r.user?.login, r.body);
    if (!feedback || !r.submitted_at) continue;
    await record({ kind: 'pm-comment', ticket, pr: number, source: r.html_url, author: r.user!.login, date: r.submitted_at, id: `r${r.id}`, feedback: `Review (${r.state.toLowerCase()}):\n\n${feedback}` });
  }
  const comments = await all<{ id: number; user: { login: string } | null; body: string; html_url: string; created_at: string; path: string; line: number | null }>(`/pulls/${number}/comments`, 1000);
  for (const c of comments) {
    const feedback = pmFeedback(c.user?.login, c.body);
    if (!feedback) continue;
    await record({ kind: 'pm-comment', ticket, pr: number, source: c.html_url, author: c.user!.login, date: c.created_at, id: `rc${c.id}`, feedback: `On \`${c.path}${c.line ? `:${c.line}` : ''}\`:\n\n${feedback}` });
  }
}

if (eventName === 'issue_comment') await fromComment();
else if (eventName === 'issues') await fromSendBack();
else if (eventName === 'workflow_run') await fromReviews();
else console.log(`Nothing to record for ${eventName}`);
