// Writes the Designer's pre-filtered context file (#81, decision 5). A
// workflow step runs it, never the model, so no one else's text on this
// public repo reaches the agent: the ticket's body only if the Project Manager
// or chesamel-bot wrote it, and only their comments. It also shows each open
// ticket this one blocks (the work the Brief is for), with the same filter.
//
//   GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/repo TICKET=123 OUT=.site-agent/context.md node .github/agents/designer-context.ts

import { readFileSync } from 'node:fs';
import { writeContext } from './context-parts.ts';
import { PR_SHAPE_CARD } from './context-rules.ts';
import { BOT, PROJECT_MANAGER, isTrusted, isTrustedComment, roleOf } from './engine.ts';
import { DESIGNER_MAX_TURNS, MAX_SCREENSHOTS, SHOTS_DIR } from './designer-rules.ts';
import { all, api, labels, type Issue } from './github.ts';

const ticket = Number(process.env.TICKET);
const out = process.env.OUT ?? '';
if (!ticket || !out) throw new Error('TICKET and OUT are required');

type Comment = { user: { login: string } | null; created_at: string; body: string };
const file = (path: string) => `### ${path}\n\n${readFileSync(path, 'utf8').trim()}\n`;
const trustedComments = async (n: number) => (await all<Comment>(`/issues/${n}/comments`, 1000)).filter(isTrustedComment);
const showComments = (cs: Comment[], depth = '###') => cs.map((c) => `${depth} ${c.user!.login}, ${c.created_at}\n\n${c.body.trim()}\n`);

const issue = await api<Issue>(`/issues/${ticket}`);
const author = issue.user?.login ?? '';
if (!isTrusted(author)) throw new Error(`#${ticket}'s body was written by ${author}: not started`);
if (roleOf(labels(issue)) !== 'designer') throw new Error(`#${ticket} isn't a role:designer ticket: not started`);

const comments = await trustedComments(ticket);
const vars: Record<string, string> = { TICKET: String(ticket), REPO: process.env.GITHUB_REPOSITORY ?? '', TURNS: String(DESIGNER_MAX_TURNS), SHOTS: SHOTS_DIR, MAX: String(MAX_SCREENSHOTS) };
const runRules = readFileSync('.github/agents/run-designer.md', 'utf8').replace(/\{([A-Z]+)\}/g, (m, k: string) => vars[k] ?? m);
const blocks = (await all<Issue>(`/issues/${ticket}/dependencies/blocking`, 200)).filter((b) => b.state === 'open');

const parts = [
  `# Context for the Designer on #${ticket}`,
  `Written by a workflow step (#81). This file is the only place to read the ticket and its comments: you have no \`gh\` and no web fetch.`,
  runRules.trim(),
  `## Role and Company Knowledge`,
  file('site-agents/company-knowledge.md'),
  file('site-agents/designer/role.md'),
  file('site-agents/designer/lessons.md'),
  // #1074: the pull request shape card, in place of the whole handoff guide (looked up by heading).
  file(PR_SHAPE_CARD),
  `## Ticket #${ticket}: ${issue.title}`,
  `Labels: ${labels(issue).join(', ') || 'none'}. Body by ${author}.`,
  (issue.body ?? '').trim(),
  `## Comments on #${ticket} by ${PROJECT_MANAGER} or ${BOT} (${comments.length}, oldest first)`,
  ...showComments(comments),
  `## Open tickets #${ticket} blocks (${blocks.length}): the work your Brief is for`,
];
for (const b of blocks.sort((x, y) => x.number - y.number)) {
  const bAuthor = b.user?.login ?? '';
  parts.push(`### #${b.number}: ${b.title}`, `Role: ${roleOf(labels(b)) ?? 'none'}. Body by ${bAuthor}.`, isTrusted(bAuthor) ? (b.body ?? '').trim() : `(Body not shown: written by ${bAuthor}.)`);
}

writeContext(out, parts.join('\n\n'));
console.log(`Wrote ${out}: #${ticket}, ${comments.length} trusted comments, blocks ${blocks.length}`);
