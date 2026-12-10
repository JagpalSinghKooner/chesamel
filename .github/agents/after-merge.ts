// After a merge (#17 item 4), for a pull request labelled `agent-pr`: opens
// its `## Follow-ups` as sub-issues first (#230, follow-ups-github.ts), then posts its
// `## Handoff` on the ticket and on each ticket it unblocks, removes
// `in-progress` and `awaiting-pm` (#1225), closes the ticket and each ticket an `Also:` line beside its
// `Ticket:` line names (#1029, also-close.ts), and closes a split parent once its last
// child is closed, firing `request-done` (decision 40, Q11). The dispatcher
// job that runs next starts the next frontier ticket and the conflict merges.
//
// The order is the grilling's on #230: follow-ups, then the handoff, then the
// parent-close check, so a parent never closes a moment before its follow-up
// exists. A list that doesn't parse, or would open more than 5 tickets, opens
// none: the ticket gets `needs-human` and stays open, so its parent can't close.
//
// Runs in .github/workflows/dispatcher.yml as chesamel-bot, with a token
// minted for this job only. It never checks out or runs the pull request.
//
//   GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/repo PR_NUMBER=123 node .github/agents/after-merge.ts

import { appendFileSync } from 'node:fs';
import { AGENT_PR, AWAITING_PM, IN_PROGRESS, PROJECT_MANAGER, alsoTicketsOf, extractHandoff, handoffComment, ticketOf } from './engine.ts';
import { all, api, dispatch, post, removeLabel, type Issue } from './github.ts';
import { openFollowUps } from './follow-ups-github.ts';
import { closeSplitParent, requestDone } from './parent-close.ts';
import { closeAlsoTickets, handoffMark } from './also-close.ts';

const number = Number(process.env.PR_NUMBER);
if (!number) throw new Error('PR_NUMBER is required');

interface Pull {
  number: number;
  html_url: string;
  merged_at: string | null;
  body: string | null;
  head: { ref: string };
  labels: { name: string }[];
}

const marker = (ticket: number) => handoffMark(ticket, number);

async function commentOnce(n: number, body: string, mark: string) {
  const comments = await all<{ body: string }>(`/issues/${n}/comments`, 1000);
  if (comments.some((c) => c.body.includes(mark))) return console.log(`#${n} already has it`);
  await post(`/issues/${n}/comments`, { body: `${mark}\n${body}` });
  console.log(`Posted on #${n}`);
}

async function main() {
  const pr = await api<Pull>(`/pulls/${number}`);
  if (!pr.merged_at) return console.log(`#${number} is not merged`);
  if (!pr.labels.some((l) => l.name === AGENT_PR)) return console.log(`#${number} has no ${AGENT_PR} label: a local window posts its own handoff`);
  const ticket = ticketOf(pr.body, pr.head.ref);
  if (!ticket) return console.log(`#${number} names no ticket`);

  // #230: follow-ups first, so each exists before the ticket or its parent can close.
  const followUps = await openFollowUps({ api, post, all }, { kind: 'pr', ticket, pr: number, url: pr.html_url }, pr.body, 2);

  const issue = await api<Issue>(`/issues/${ticket}`);
  const handoff = extractHandoff(pr.body);
  if (!handoff) {
    await commentOnce(
      ticket,
      `@${PROJECT_MANAGER}, ${pr.html_url} merged without a \`## Handoff\` section (Q6), so #${ticket} stays open. Post the handoff and close it by hand.`,
      `<!-- no-handoff: #${number} -->`,
    );
    await removeLabel(ticket, IN_PROGRESS);
    await removeLabel(ticket, AWAITING_PM);
    return;
  }

  const comment = handoffComment(ticket, issue.title, pr.html_url, handoff);
  const unblocks = (await all<Issue>(`/issues/${ticket}/dependencies/blocking`, 200)).filter((i) => i.state === 'open');
  for (const n of [ticket, ...unblocks.map((i) => i.number)]) await commentOnce(n, comment, marker(ticket));

  await removeLabel(ticket, IN_PROGRESS);
  // #1225 decision 4: its wait for the Project Manager is over.
  await removeLabel(ticket, AWAITING_PM);
  if (!followUps) return console.log(`#${ticket} stays open: its follow-ups weren't opened (needs-human)`);
  if (issue.state === 'open') await post(`/issues/${ticket}`, { state: 'closed', state_reason: 'completed' }, 'PATCH');
  console.log(`Closed #${ticket}`);

  // #1029: each ticket an `Also:` line beside the `Ticket:` line names closes too,
  // with the same handoff (#1003 left #965 open: only the Ticket: line was read).
  // #1174: only open Role tickets under #<ticket>'s own parent close; each
  // refused number is listed in this step's summary.
  const refused: string[] = [];
  const also = await closeAlsoTickets({ api, post, all }, alsoTicketsOf(pr.body).filter((n) => n !== ticket), {
    ticket,
    pr: number,
    prUrl: pr.html_url,
    handoff,
    refuse: (n, reason) => refused.push(`- #${n} ${reason}`),
  });
  if (refused.length && process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Also: numbers not closed (#1174)\n\n${refused.join('\n')}\n\n`);
  }

  // Decision 40: a split parent closes with its last child, which starts the
  // Coordinator's whole-request check (decision 35) through the entry point.
  // Checked once every named ticket is closed, so siblings close their parent once.
  for (const n of [ticket, ...also]) await closeParentOf(n);
}

async function closeParentOf(ticket: number) {
  const parent = await closeSplitParent({ api, post, all }, ticket);
  if (parent) await dispatch(requestDone(parent, ticket));
}

await main();
