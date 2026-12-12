// Writes the Coordinator's pre-filtered context file (#79, decision 5). A
// workflow step runs it, never the model, so no one else's text on this
// public repo reaches the agent: the request's body only if the Project
// Manager wrote it (a split) or the Project Manager or chesamel-bot wrote it (a
// check), and only their comments. A check also gets each child, its trusted
// comments (the handoffs) and its merged pull requests. An intake (#920) gets
// chesamel-bot's slack-request record, only for someone in people.json, and
// the Request Channels from channels.json.
//
//   GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/repo TICKET=123 MODE=split OUT=.site-agent/context.md node .github/agents/coordinator-context.ts

import { readFileSync } from 'node:fs';
import { writeContext } from './context-parts.ts';
import { PR_SHAPE_CARD } from './context-rules.ts';
import { BOT, PARKED, PROJECT_MANAGER, SLACK_REQUEST_AUTHOR, isTrusted, isTrustedBody, isTrustedComment, roleOf, ticketOf } from './engine.ts';
import { CHANGE_REQUEST, MAX_SEND_BACKS, PARKED_CHILD_NOTE, PREVIEW, SLACK_REQUEST, type Mode } from './coordinator-rules.ts';
import { STRICTEST_FIRST, channelById, listedRequester, parseChannels, parsePeople, parseRequest } from './slack-intake.ts';
import { ROUNDS_CAP, parseState } from './slack-summary.ts';
import { latePlan } from './slack-split.ts';
import { overlapListing, type ListedRequest } from './slack-overlap.ts';
import { all, api, labels, type Issue } from './github.ts';

const ticket = Number(process.env.TICKET);
const mode = process.env.MODE as Mode;
const out = process.env.OUT ?? '';
const sha = process.env.MAIN_SHA ?? '';
if (!ticket || !['split', 'check', 'intake'].includes(mode) || !out) throw new Error('TICKET, MODE (split, check or intake) and OUT are required');

type Comment = { user: { login: string } | null; created_at: string; body: string };
const file = (path: string) => `### ${path}\n\n${readFileSync(path, 'utf8').trim()}\n`;
const trustedComments = async (n: number) => (await all<Comment>(`/issues/${n}/comments`, 1000)).filter(isTrustedComment);
const showComments = (cs: Comment[], depth = '###') => cs.map((c) => `${depth} ${c.user!.login}, ${c.created_at}\n\n${c.body.trim()}\n`);

const issue = await api<Issue>(`/issues/${ticket}`);
const author = issue.user?.login ?? '';
// A split needs the Project Manager's own request (#79); a check runs on any trusted split parent (decision 35).
// #920: an intake needs a slack-request record for someone in people.json (Q1 on #18),
// opened by chesamel-records (#1247, SLACK_REQUEST_AUTHOR): one chesamel-bot opened starts nothing.
// #922: so does the split of a Slack request, once its Request Summary is confirmed.
const slack = labels(issue).includes(SLACK_REQUEST) && author === SLACK_REQUEST_AUTHOR && mode !== 'check';
if (mode === 'split' && author !== PROJECT_MANAGER && !slack) throw new Error(`#${ticket}'s body was written by ${author}: not started`);
if (mode === 'check' && !isTrustedBody({ author, labels: labels(issue) })) throw new Error(`#${ticket}'s body was written by ${author}: not started`);
const people = slack || mode === 'intake' ? parsePeople(readFileSync('.github/policy/people.json', 'utf8')) : [];
const channels = slack || mode === 'intake' ? parseChannels(readFileSync('.github/policy/channels.json', 'utf8')) : [];
const requester = slack || mode === 'intake' ? listedRequester({ author, labels: labels(issue), body: issue.body }, people, SLACK_REQUEST_AUTHOR) : null;
if ((slack || mode === 'intake') && !requester) throw new Error(`#${ticket} isn't a ${SLACK_REQUEST} record by ${SLACK_REQUEST_AUTHOR} for someone in people.json: not started`);
if (mode === 'split' && slack && parseState(issue.body)?.stage !== 'confirmed') throw new Error(`#${ticket}'s Request Summary isn't confirmed: not split (#922)`);

const comments = await trustedComments(ticket);
const vars: Record<string, string> = { TICKET: String(ticket), MODE: mode, REPO: process.env.GITHUB_REPOSITORY ?? '', PREVIEW, SHA: sha, MAX: String(MAX_SEND_BACKS) };
const runRules = readFileSync('.github/agents/run-coordinator.md', 'utf8').replace(/\{([A-Z]+)\}/g, (m, k: string) => vars[k] ?? m);

const record = slack || mode === 'intake' ? parseRequest(issue.body)! : null;
// #924: a later reply to judge, or a late change to split, on a Slack request with Role tickets.
const state = slack || mode === 'intake' ? parseState(issue.body) : null;
const judging = mode === 'intake' && !!state?.judge;
const lateChildren = (mode === 'intake' || (mode === 'split' && slack)) && (judging || state?.late) ? await all<Issue>(`/issues/${ticket}/sub_issues`, 100) : [];
const plan = mode === 'split' && slack && state?.late && lateChildren.length ? latePlan(lateChildren.map((c) => ({ number: c.number, open: c.state === 'open', labels: labels(c) }))) : null;
const judgedBy = judging ? (people.find((p) => p.slack === state!.judge)?.name ?? 'someone') : '';
const job =
  judging
    ? `Judge the newest reply in Slack request #${ticket}'s thread, from ${judgedBy}${state!.judge === record!.user ? ', its Requester' : ''} (#924, Mode \`intake\`, "A later reply"): an addition to this request, something unrelated, or no change at all.`
    : plan
    ? `Split the confirmed late change to Slack request #${ticket} (#924): ${plan.do === 'rewrite' ? 'no Role ticket has started, so split the whole revised Request Summary; the apply step closes the old tickets and opens yours in their place' : 'work has started, so split only what the revised Request Summary adds to the tickets listed below; the apply step adds them to the request, blocked by the work being built'}.`
    : mode === 'split' && slack
    ? `Split Slack request #${ticket} into Role tickets by its confirmed Request Summary, naming what each ticket changes (#922), or ask the Project Manager a clarifying question first.`
    : mode === 'split'
    ? `Split request #${ticket} into Role tickets, or ask the Project Manager a clarifying question first.`
    : mode === 'intake'
      ? `Take in Slack request #${ticket}, posted in #${channelById(channels, record!.channel)?.name ?? record!.channel}: say whether it asks for a change to the website, and if it does, which Request Channels its parts belong to and its next step: a round of at most 3 questions, each with your recommended answer, or the Request Summary once nothing is open (#921, #961; rounds asked so far: ${state?.rounds ?? 0} of at most ${ROUNDS_CAP}, then the Project Manager).`
      : `Check the finished whole of #${ticket} against its words on the Preview (${PREVIEW}, \`main\` at ${sha.slice(0, 7) || 'its latest commit'}), and answer \`match\` or \`mismatch\`.`;
const heading = labels(issue).includes(CHANGE_REQUEST) ? 'Change Request' : labels(issue).includes(SLACK_REQUEST) ? 'Slack request' : 'Split parent';
const requestChannels =
  slack || mode === 'intake'
    ? [
        `## The Request Channels (ADR-0016 decision 7, \`.github/policy/channels.json\`), strictest first`,
        STRICTEST_FIRST.map((name) => {
          const c = channels.find((x) => x.name === name)!;
          return `- \`${name}\`: ${c.for}${c.id === record!.channel ? ' (posted here)' : ''}`;
        }).join('\n'),
      ]
    : [];

const parts = [
  `# Context for the Coordinator on #${ticket}`,
  `Written by a workflow step (#79). This file is the only place to read the request, its children and their comments: you have no \`gh\` and no web fetch.`,
  `## Your job this run\n\n${job}`,
  runRules.trim(),
  `## Role and Company Knowledge`,
  file('site-agents/company-knowledge.md'),
  file('site-agents/coordinator/role.md'),
  file('site-agents/coordinator/lessons.md'),
  // #1074: the pull request shape card, in place of the whole handoff guide (looked up by heading).
  file(PR_SHAPE_CARD),
  file('.github/ISSUE_TEMPLATE/ticket.md'),
  ...requestChannels,
  `## ${heading} #${ticket}: ${issue.title}`,
  `Labels: ${labels(issue).join(', ') || 'none'}. State: ${issue.state}. Body by ${author}.`,
  (issue.body ?? '').trim(),
  `## Comments on #${ticket} by ${PROJECT_MANAGER} or ${BOT} (${comments.length}, oldest first)`,
  ...showComments(comments),
];

// #924: the request's Role tickets, so a judged reply or a late change is read against them.
if (lateChildren.length) {
  parts.push(`## Its ${lateChildren.length} Role tickets, oldest first (#924)`);
  for (const c of lateChildren.sort((a, b) => a.number - b.number)) {
    parts.push(`- #${c.number}: ${isTrusted(c.user?.login) ? c.title : `(title not shown: written by ${c.user?.login ?? 'unknown'})`}. Role: ${roleOf(labels(c)) ?? 'none'}. State: ${c.state}. Labels: ${labels(c).join(', ') || 'none'}.`);
  }
}

// #964 (decision 35, Q39): every other open confirmed Slack request, so the split can name an overlap.
if (mode === 'split' && slack) {
  const others: ListedRequest[] = [];
  for (const o of await all<Issue>(`/issues?labels=${SLACK_REQUEST}&state=open`, 200)) {
    const r = o.number !== ticket && o.user?.login === SLACK_REQUEST_AUTHOR ? parseRequest(o.body) : null;
    const s = r ? parseState(o.body) : null;
    if (!r || s?.stage !== 'confirmed') continue;
    const kids = await all<Issue>(`/issues/${o.number}/sub_issues`, 100);
    others.push({ number: o.number, name: r.name, user: r.user, state: s, children: kids.map((c) => ({ number: c.number, open: c.state === 'open', labels: labels(c), title: isTrusted(c.user?.login) ? c.title : '(title not shown)', role: roleOf(labels(c)) })) });
  }
  const selfChildren = (state?.late ? lateChildren : await all<Issue>(`/issues/${ticket}/sub_issues`, 100)).map((c) => ({ number: c.number, open: c.state === 'open', labels: labels(c) }));
  parts.push(overlapListing({ number: ticket, user: record!.user, children: selfChildren }, others));
}

if (mode === 'check') {
  const children = await all<Issue>(`/issues/${ticket}/sub_issues`, 100);
  const pulls = (
    await all<{ number: number; title: string; html_url: string; merged_at: string | null; merge_commit_sha: string | null; body: string | null; head: { ref: string }; user: { login: string } | null }>(
      '/pulls?state=closed&sort=updated&direction=desc',
      300,
    )
  ).filter((p) => p.merged_at);
  parts.push(`## Its ${children.length} sub-issues, oldest first`);
  for (const c of children.sort((a, b) => a.number - b.number)) {
    const cAuthor = c.user?.login ?? '';
    const merged = pulls.filter((p) => ticketOf(p.body, p.head.ref) === c.number);
    parts.push(
      `### #${c.number}: ${c.title}`,
      `Role: ${roleOf(labels(c)) ?? 'none'}. State: ${c.state}. Body by ${cAuthor}.`,
      ...(c.state === 'open' && labels(c).includes(PARKED) ? [PARKED_CHILD_NOTE] : []),
      isTrusted(cAuthor) ? (c.body ?? '').trim() : `(Body not shown: written by ${cAuthor}.)`,
      `#### Merged pull requests (${merged.length})`,
      ...merged.map((p) => `- #${p.number} ${p.title}, merged ${p.merged_at}, commit \`${p.merge_commit_sha}\` (read it with \`git show\`)`),
      `#### Comments on #${c.number} by ${PROJECT_MANAGER} or ${BOT}`,
      ...showComments(await trustedComments(c.number), '#####'),
    );
  }
}

writeContext(out, parts.join('\n\n'));
console.log(`Wrote ${out}: #${ticket} (${mode}), ${comments.length} trusted comments`);
