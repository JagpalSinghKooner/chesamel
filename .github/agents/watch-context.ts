// Writes the Coordinator's context file for mode `watch` (#632). A workflow
// step runs it, never the model, so no one else's text on this public repo
// reaches the agent: only open tickets whose body the Project Manager or
// chesamel-bot wrote, each body cut at BODY_LIMIT, and no comment text at
// all, only whether the Project Manager commented (from one search).
//
//   GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/repo OUT=.site-agent/context.md node .github/agents/watch-context.ts

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { BOT, PROJECT_MANAGER, isTrusted } from './engine.ts';
import { MAX_SEND_BACKS, PREVIEW } from './coordinator-rules.ts';
import { CIRCLE_DAYS, CIRCLE_MIN, NEEDS_TRIAGE, WATCH_MARK } from './watch-rules.ts';
import { all, api, labels, repo, type Issue } from './github.ts';

const out = process.env.OUT ?? '';
if (!out) throw new Error('OUT is required');
const BODY_LIMIT = 1500;

type Full = Issue & { created_at: string; comments: number };
const file = (path: string) => `### ${path}\n\n${readFileSync(path, 'utf8').trim()}\n`;

const open = (await all<Full>('/issues?state=open&sort=created&direction=asc', 1000)).filter((i) => !i.pull_request);
const shown = open.filter((i) => isTrusted(i.user?.login));
// One search for the tickets the Project Manager commented on, instead of a call per ticket.
const q = encodeURIComponent(`repo:${repo} is:issue is:open commenter:${PROJECT_MANAGER}`);
const answered = new Set<number>();
for (let page = 1; page <= 10; page++) {
  const res = await api<{ items: { number: number }[] }>(`/search/issues?q=${q}&per_page=100&page=${page}`);
  for (const i of res.items) answered.add(i.number);
  if (res.items.length < 100) break;
}
// A priority is suggested once: read chesamel-bot's comments only on the tickets that could get one.
const suggested = new Set<number>();
for (const i of shown.filter((i) => labels(i).includes(NEEDS_TRIAGE) && !labels(i).some((l) => l.startsWith('priority:')))) {
  const cs = await all<{ user: { login: string } | null; body: string | null }>(`/issues/${i.number}/comments`, 1000);
  if (cs.some((c) => c.user?.login === BOT && (c.body ?? '').includes(WATCH_MARK.priority))) suggested.add(i.number);
}

const vars: Record<string, string> = { TICKET: 'none', MODE: 'watch', REPO: repo, PREVIEW, SHA: '', MAX: String(MAX_SEND_BACKS) };
const runRules = readFileSync('.github/agents/run-coordinator.md', 'utf8').replace(/\{([A-Z]+)\}/g, (m, k: string) => vars[k] ?? m);
const cut = (body: string | null) => {
  const b = (body ?? '').trim().replace(/\r\n/g, '\n');
  return b.length > BODY_LIMIT ? `${b.slice(0, BODY_LIMIT)}\n\n(cut at ${BODY_LIMIT} characters)` : b;
};

const parts = [
  '# Context for the Coordinator: watch',
  'Written by a workflow step (#632). This file is the only place to read the open tickets: you have no `gh` and no web fetch.',
  `## Your job this run\n\nLook over the open tickets below and answer \`watch\`: duplicates to close, priorities to suggest on \`${NEEDS_TRIAGE}\` tickets, gate tickets to give \`role:harness-developer\`, and circles to merge (${CIRCLE_MIN} or more tickets on one area within ${CIRCLE_DAYS} days, #637).`,
  runRules.trim(),
  '## Role and Company Knowledge',
  file('site-agents/company-knowledge.md'),
  file('site-agents/coordinator/role.md'),
  file('site-agents/coordinator/lessons.md'),
  `## Open tickets (${shown.length} shown, oldest first)`,
  `${open.length - shown.length} more open issues were written by someone other than ${PROJECT_MANAGER} or ${BOT}, so they are not shown and never acted on.`,
];
for (const i of shown) {
  parts.push(
    `### #${i.number}: ${i.title}`,
    [
      `Labels: ${labels(i).join(', ') || 'none'}. Opened ${i.created_at} by ${i.user?.login}.`,
      `Comments from ${PROJECT_MANAGER}'s own account: ${answered.has(i.number) ? 'yes' : 'no'}.`,
      ...(suggested.has(i.number) ? ['A priority was already suggested: leave it out of `priorities`.'] : []),
    ].join(' '),
    cut(i.body),
  );
}

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, parts.join('\n\n') + '\n');
console.log(`Wrote ${out}: ${shown.length} open tickets shown, ${answered.size} with the Project Manager's comments`);
