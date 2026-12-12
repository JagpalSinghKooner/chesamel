// Writes the Reviewer's pre-filtered prompt file (#24 item 2, decision 5). A
// workflow step runs it, never the model: the Reviewer's Role description and
// Company Knowledge, the pull request's body and diff, and its ticket's body
// with only the comments by the Project Manager or chesamel-bot.
//
//   GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/repo PR_NUMBER=1 SHA=… BASE_SHA=… TICKET=2 AGENT_PR=true PREVIEW=https://… OUT=.site-agent/review.md node .github/agents/review-context.ts

import { readFileSync } from 'node:fs';
import { writeContext } from './context-parts.ts';
import { PR_SHAPE_CARD } from './context-rules.ts';
import { BOT, PROJECT_MANAGER, isTrustedComment, isTrustedTicket, roleOf } from './engine.ts';
import { HttpError, all, api, type Issue } from './github.ts';
import { unsourcedSection } from './review-rules.ts';
import { requiredStepsSection } from './required-steps.ts';
import { reviewFollowUps } from './follow-ups-github.ts';
import { readOnly } from './read-only-client.ts';
import { pmSummarySection } from './pm-summary.ts';

const number = Number(process.env.PR_NUMBER);
const sha = process.env.SHA ?? '';
const base = process.env.BASE_SHA ?? '';
const ticket = Number(process.env.TICKET) || null;
const agentPr = process.env.AGENT_PR === 'true';
const preview = process.env.PREVIEW ?? '';
const out = process.env.OUT ?? '';
if (!number || !sha || !out) throw new Error('PR_NUMBER, SHA and OUT are required');

/** Keeps the prompt within reach; the Reviewer reads the rest with `git -C pr diff`. */
const DIFF_LIMIT = 150_000;

const file = (path: string) => `### ${path}\n\n${readFileSync(path, 'utf8').trim()}\n`;

const pr = await api<{ title: string; body: string | null; user: { login: string }; labels: { name: string }[]; head: { ref: string } }>(`/pulls/${number}`);
let diff = await api<string>(`/pulls/${number}`, { headers: { accept: 'application/vnd.github.diff' } }).catch((e: HttpError) => {
  if (e.status === 406 || e.status === 422) return ''; // too large for the API
  throw e;
});
const files = await all<{ filename: string; status: string; previous_filename?: string; additions: number; deletions: number }>(`/pulls/${number}/files`, 3000);
const truncated = diff.length > DIFF_LIMIT || !diff;
if (diff.length > DIFF_LIMIT) diff = diff.slice(0, DIFF_LIMIT);

// #171: the ticket's Role, whose Required steps the Reviewer checks.
let ticketRole: string | null = null;
let ticketPart = `No ticket is linked (no \`Ticket: #<n>\` line and no \`<n>-\` branch).`;
if (ticket) {
  const issue = await api<Issue>(`/issues/${ticket}`);
  const author = issue.user?.login ?? '';
  // #1248: an undo ticket chesamel-records opened counts as trusted too (isTrustedTicket()).
  const trusted = isTrustedTicket({ author, body: issue.body });
  if (trusted) ticketRole = roleOf(issue.labels.map((l) => l.name));
  // #1240: and chesamel-records' copy of the Project Manager's #web-pm reply (isTrustedComment()).
  const comments = (await all<{ user: { login: string } | null; created_at: string; body: string }>(`/issues/${ticket}/comments`, 1000)).filter(isTrustedComment);
  ticketPart = trusted
    ? [
        `## Ticket #${ticket}: ${issue.title}`,
        `Labels: ${issue.labels.map((l) => l.name).join(', ')}. Body by ${author}.`,
        (issue.body ?? '').trim(),
        `## Ticket comments by ${PROJECT_MANAGER} or ${BOT} (${comments.length}, oldest first)`,
        ...comments.map((c) => `### ${c.user!.login}, ${c.created_at}\n\n${c.body.trim()}\n`),
      ].join('\n\n')
    : `Ticket #${ticket}'s body was written by ${author}, not the Project Manager or ${BOT}, so it is left out. Send the pull request back: it names an untrusted ticket.`;
}

const vars: Record<string, string> = {
  PR: String(number),
  SHA: sha,
  BASE: base,
  TICKET: ticket ? String(ticket) : 'none',
  KIND: agentPr ? 'agent-pr' : 'own',
  PREVIEW: preview || '(none found)',
};
const rules = readFileSync('.github/agents/run-reviewer.md', 'utf8').replace(/\{([A-Z]+)\}/g, (m, k: string) => vars[k] ?? m);

const parts = [
  `# Context for the Reviewer on pull request #${number}`,
  `Written by a workflow step (#24). This file is the only place to read the pull request, its ticket and their comments: there is no \`gh\`, no API and no web.`,
  rules.trim(),
  `## Role and Company Knowledge`,
  file('site-agents/company-knowledge.md'),
  file('site-agents/reviewer/role.md'),
  file('site-agents/reviewer/lessons.md'),
  // #1037: the card the builders get in place of handoff.md, to check the pull request's shape against;
  // #1074: in place of the whole guide here too (looked up by heading).
  file(PR_SHAPE_CARD),
  `## Pull request #${number}: ${pr.title}`,
  `Opened by ${pr.user.login}. Branch \`${pr.head.ref}\`. Labels: ${pr.labels.map((l) => l.name).join(', ') || 'none'}. Head \`${sha}\`, base \`${base}\`.`,
  `### Body\n\n${(pr.body ?? '').trim() || '(empty)'}`,
  // #174: the handoff lines with no source, for the Reviewer to judge.
  ...(agentPr ? [unsourcedSection(pr.body)] : []),
  // #171: the same Required steps list the ticket's Role followed, from main's run rules.
  ...(agentPr ? [requiredStepsSection(ticketRole)] : []),
  // #230: the follow-ups list and the found work to match against it; #253: through a client that can't write.
  ...(agentPr ? [await reviewFollowUps(readOnly({ api, all }), { body: pr.body, sha, ticket, diff })] : []),
  // #658 (ADR-0014): a Harness Developer pull request touching a guardrail opens with `## For the Project Manager`.
  ...(agentPr ? [pmSummarySection(ticketRole, files, pr.body)].filter((s): s is string => !!s) : []),
  `### Files changed (${files.length})\n\n${files.map((f) => `- \`${f.filename}\` ${f.status} +${f.additions} -${f.deletions}`).join('\n')}`,
  `### Diff${truncated ? ` (cut short: read the rest with \`git -C pr diff ${base}...HEAD -- <file>\`)` : ''}\n\n\`\`\`\`diff\n${diff}\n\`\`\`\``,
  ticketPart,
];

writeContext(out, parts.join('\n\n'));
console.log(`Wrote ${out}: #${number}, ${files.length} files, ticket ${ticket ?? 'none'}`);
