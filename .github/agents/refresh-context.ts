// Writes the Coordinator's context file for mode `refresh` (#633). A workflow
// step runs it, never the model, so no one else's text on this public repo
// reaches the agent: the stale ticket's body (only if the Project Manager or
// chesamel-bot wrote it) and their comments on it, then every other open
// ticket they wrote, each body cut at BODY_LIMIT, to find a duplicate.
//
//   GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/repo TICKET=123 MAIN_SHA=… OUT=.site-agent/context.md node .github/agents/refresh-context.ts

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { BOT, PROJECT_MANAGER, isTrusted } from './engine.ts';
import { MAX_SEND_BACKS, PREVIEW } from './coordinator-rules.ts';
import { all, api, labels, repo, type Issue } from './github.ts';

const ticket = Number(process.env.TICKET);
const out = process.env.OUT ?? '';
// No Preview job in a refresh: main's head is the commit this run started on.
const sha = process.env.MAIN_SHA || process.env.GITHUB_SHA || '';
if (!ticket || !out) throw new Error('TICKET and OUT are required');
const BODY_LIMIT = 1500;

type Full = Issue & { created_at: string };
type Comment = { user: { login: string } | null; created_at: string; body: string };
const file = (path: string) => `### ${path}\n\n${readFileSync(path, 'utf8').trim()}\n`;
const cut = (body: string | null) => {
  const b = (body ?? '').trim().replace(/\r\n/g, '\n');
  return b.length > BODY_LIMIT ? `${b.slice(0, BODY_LIMIT)}\n\n(cut at ${BODY_LIMIT} characters)` : b;
};

/** The body as it is, in a fence longer than any run of tildes inside it, so nothing in it is changed. */
const fence = (body: string) => {
  const f = '~'.repeat(Math.max(3, ...(body.match(/~+/g) ?? []).map((t) => t.length + 1)));
  return `${f}markdown\n${body}\n${f}`;
};

const issue = await api<Full>(`/issues/${ticket}`);
const author = issue.user?.login ?? '';
if (!isTrusted(author)) throw new Error(`#${ticket}'s body was written by ${author}: not refreshed`);
const comments = (await all<Comment>(`/issues/${ticket}/comments`, 1000)).filter((c) => isTrusted(c.user?.login));
const others = (await all<Full>('/issues?state=open&sort=created&direction=asc', 1000)).filter((i) => !i.pull_request && i.number !== ticket && isTrusted(i.user?.login));

const vars: Record<string, string> = { TICKET: String(ticket), MODE: 'refresh', REPO: repo, PREVIEW, SHA: sha, MAX: String(MAX_SEND_BACKS) };
const runRules = readFileSync('.github/agents/run-coordinator.md', 'utf8').replace(/\{([A-Z]+)\}/g, (m, k: string) => vars[k] ?? m);

const parts = [
  `# Context for the Coordinator: refresh #${ticket}`,
  'Written by a workflow step (#633). This file is the only place to read the ticket, its comments and the other open tickets: you have no `gh` and no web fetch.',
  `## Your job this run\n\nTicket #${ticket} is \`stale\`: a merge changed a file its body names. It is about to start, so refresh it once against \`main\` as it stands now (${sha ? `\`${sha.slice(0, 7)}\`` : 'this checkout'}), fixing facts only, and answer \`refresh\`.`,
  runRules.trim(),
  '## Role and Company Knowledge',
  file('site-agents/company-knowledge.md'),
  file('site-agents/coordinator/role.md'),
  file('site-agents/coordinator/lessons.md'),
  file('.github/ISSUE_TEMPLATE/ticket.md'),
  `## Ticket #${ticket}: ${issue.title}`,
  `Labels: ${labels(issue).join(', ') || 'none'}. Opened ${issue.created_at} by ${author}.`,
  '### Its body, exactly (each `find` you write is matched against this text)',
  fence((issue.body ?? '').replace(/\r\n/g, '\n')),
  `### Comments on #${ticket} by ${PROJECT_MANAGER} or ${BOT} (${comments.length}, oldest first)`,
  ...comments.map((c) => `#### ${c.user!.login}, ${c.created_at}\n\n${c.body.trim()}\n`),
  `## The other open tickets (${others.length}, oldest first), to find a duplicate`,
  `Only tickets whose body ${PROJECT_MANAGER} or ${BOT} wrote. Bodies cut at ${BODY_LIMIT} characters.`,
  ...others.flatMap((i) => [`### #${i.number}: ${i.title}`, `Labels: ${labels(i).join(', ') || 'none'}. Opened ${i.created_at} by ${i.user?.login}.`, cut(i.body)]),
];

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, parts.join('\n\n') + '\n');
console.log(`Wrote ${out}: #${ticket} (refresh), ${comments.length} trusted comments, ${others.length} other open tickets`);
