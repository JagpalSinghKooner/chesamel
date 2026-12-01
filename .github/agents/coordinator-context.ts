// Writes the Coordinator's pre-filtered context file (#79, decision 5). A
// workflow step runs it, never the model, so no one else's text on this
// public repo reaches the agent: the request's body only if the Project
// Manager wrote it (a split) or the Project Manager or chesamel-bot wrote it (a
// check), and only their comments. A check also gets each child, its trusted
// comments (the handoffs) and its merged pull requests.
//
//   GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/repo TICKET=123 MODE=split OUT=.site-agent/context.md node .github/agents/coordinator-context.ts

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { BOT, PROJECT_MANAGER, isTrusted, roleOf, ticketOf } from './engine.ts';
import { CHANGE_REQUEST, MAX_SEND_BACKS, PREVIEW, type Mode } from './coordinator-rules.ts';
import { all, api, labels, type Issue } from './github.ts';

const ticket = Number(process.env.TICKET);
const mode = process.env.MODE as Mode;
const out = process.env.OUT ?? '';
const sha = process.env.MAIN_SHA ?? '';
if (!ticket || !['split', 'check'].includes(mode) || !out) throw new Error('TICKET, MODE (split or check) and OUT are required');

type Comment = { user: { login: string } | null; created_at: string; body: string };
const file = (path: string) => `### ${path}\n\n${readFileSync(path, 'utf8').trim()}\n`;
const trustedComments = async (n: number) => (await all<Comment>(`/issues/${n}/comments`, 1000)).filter((c) => isTrusted(c.user?.login));
const showComments = (cs: Comment[], depth = '###') => cs.map((c) => `${depth} ${c.user!.login}, ${c.created_at}\n\n${c.body.trim()}\n`);

const issue = await api<Issue>(`/issues/${ticket}`);
const author = issue.user?.login ?? '';
// A split needs the Project Manager's own request (#79); a check runs on any trusted split parent (decision 35).
if (mode === 'split' ? author !== PROJECT_MANAGER : !isTrusted(author)) throw new Error(`#${ticket}'s body was written by ${author}: not started`);

const comments = await trustedComments(ticket);
const vars: Record<string, string> = { TICKET: String(ticket), MODE: mode, REPO: process.env.GITHUB_REPOSITORY ?? '', PREVIEW, SHA: sha, MAX: String(MAX_SEND_BACKS) };
const runRules = readFileSync('.github/agents/run-coordinator.md', 'utf8').replace(/\{([A-Z]+)\}/g, (m, k: string) => vars[k] ?? m);

const job =
  mode === 'split'
    ? `Split request #${ticket} into Role tickets, or ask the Project Manager a clarifying question first.`
    : `Check the finished whole of #${ticket} against its words on the Preview (${PREVIEW}, \`main\` at ${sha.slice(0, 7) || 'its latest commit'}), and answer \`match\` or \`mismatch\`.`;

const parts = [
  `# Context for the Coordinator on #${ticket}`,
  `Written by a workflow step (#79). This file is the only place to read the request, its children and their comments: you have no \`gh\` and no web fetch.`,
  `## Your job this run\n\n${job}`,
  runRules.trim(),
  `## Role and Company Knowledge`,
  file('site-agents/company-knowledge.md'),
  file('site-agents/coordinator/role.md'),
  file('site-agents/coordinator/lessons.md'),
  file('docs/agents/handoff.md'),
  file('.github/ISSUE_TEMPLATE/ticket.md'),
  `## ${labels(issue).includes(CHANGE_REQUEST) ? 'Change Request' : 'Split parent'} #${ticket}: ${issue.title}`,
  `Labels: ${labels(issue).join(', ') || 'none'}. State: ${issue.state}. Body by ${author}.`,
  (issue.body ?? '').trim(),
  `## Comments on #${ticket} by ${PROJECT_MANAGER} or ${BOT} (${comments.length}, oldest first)`,
  ...showComments(comments),
];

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
      isTrusted(cAuthor) ? (c.body ?? '').trim() : `(Body not shown: written by ${cAuthor}.)`,
      `#### Merged pull requests (${merged.length})`,
      ...merged.map((p) => `- #${p.number} ${p.title}, merged ${p.merged_at}, commit \`${p.merge_commit_sha}\` (read it with \`git show\`)`),
      `#### Comments on #${c.number} by ${PROJECT_MANAGER} or ${BOT}`,
      ...showComments(await trustedComments(c.number), '#####'),
    );
  }
}

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, parts.join('\n\n') + '\n');
console.log(`Wrote ${out}: #${ticket} (${mode}), ${comments.length} trusted comments`);
