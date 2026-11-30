// Writes a Role run's pre-filtered context file (#17 item 3, decision 5).
// A workflow step runs it, never the model, so no one else's text on this
// public repo reaches the agent: the ticket's body only if the Project Manager
// or chesamel-bot wrote it, and only their comments.
//
//   GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/repo TICKET=123 ROLE=developer MODE=build OUT=.site-agent/context.md node .github/agents/context.ts

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { BOT, PROJECT_MANAGER, isTrusted } from './engine.ts';
import { all, api, type Issue } from './github.ts';

const ticket = Number(process.env.TICKET);
const role = process.env.ROLE ?? '';
const mode = process.env.MODE ?? 'build';
const out = process.env.OUT ?? '';
const pr = process.env.PR_NUMBER ?? '';
const branch = process.env.BRANCH ?? '';
if (!ticket || !/^[a-z-]+$/.test(role) || !out) throw new Error('TICKET, ROLE and OUT are required');

const file = (path: string) => `### ${path}\n\n${readFileSync(path, 'utf8').trim()}\n`;

const issue = await api<Issue>(`/issues/${ticket}`);
const author = issue.user?.login ?? '';
if (!isTrusted(author)) throw new Error(`#${ticket}'s body was written by ${author}, not the Project Manager or chesamel-bot: not started`);

const comments = (await all<{ user: { login: string } | null; created_at: string; body: string }>(`/issues/${ticket}/comments`, 1000)).filter((c) =>
  isTrusted(c.user?.login),
);

const job =
  mode === 'rebase'
    ? `Bring pull request #${pr} (branch \`${branch}\`) up to date: merge \`origin/main\` into it, fix the conflicts, run the checks, and push. Never force-push (Q9). Don't change anything else.`
    : mode === 'fix'
      ? `Fix pull request #${pr} (branch \`${branch}\`) from its review (#24).`
      : `Build ticket #${ticket} from the latest \`main\` and open its pull request.`;

const vars: Record<string, string> = { TICKET: String(ticket), MODE: mode, REPO: process.env.GITHUB_REPOSITORY ?? '', PR: pr, BRANCH: branch };
const runRules = readFileSync(`.github/agents/run-${role}.md`, 'utf8').replace(/\{([A-Z]+)\}/g, (m, k: string) => vars[k] ?? m);

const parts = [
  `# Context for ${role} on #${ticket}`,
  `Written by a workflow step (#17). This file is the only place to read the ticket and its comments: never use \`gh issue view\`, \`gh api\` or the web.`,
  `## Your job this run\n\n${job}`,
  runRules.trim(),
  `## Role and Company Knowledge`,
  file('site-agents/company-knowledge.md'),
  file(`site-agents/${role}/role.md`),
  file(`site-agents/${role}/lessons.md`),
  file('docs/agents/handoff.md'),
  `## Ticket #${ticket}: ${issue.title}`,
  `Labels: ${issue.labels.map((l) => l.name).join(', ')}. Body by ${author}.`,
  (issue.body ?? '').trim(),
  `## Comments by ${PROJECT_MANAGER} or ${BOT} (${comments.length}, oldest first)`,
  ...comments.map((c) => `### ${c.user!.login}, ${c.created_at}\n\n${c.body.trim()}\n`),
];

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, parts.join('\n\n') + '\n');
console.log(`Wrote ${out}: #${ticket}, ${comments.length} trusted comments`);
