// #419: the parent section of a Role run's context file. A run can't read
// other issues (`gh issue view` and `gh api` are refused, ADR-0009 decision 5),
// so context.ts reads the ticket's parent for it: its body, its comments by
// the Project Manager or chesamel-bot only (the same filter as the ticket's),
// and its open and closed sub-issues with number, title and Role. Then a run
// reads the decisions it inherits and names `existing: #<n>` instead of
// guessing from the register or opening a duplicate. Pure, so it is tested
// without GitHub (tests/site-agents-context-parent.spec.ts).

import { BOT, PROJECT_MANAGER, isTrusted, roleOf } from './engine.ts';

export interface ParentIssue {
  number: number;
  title: string;
  state: 'open' | 'closed';
  user: { login: string } | null;
  labels: { name: string }[];
  body: string | null;
}

export interface SubIssue extends ParentIssue {
  closed_at: string | null;
  state_reason: string | null;
  pull_request?: unknown;
}

export interface Comment {
  user: { login: string } | null;
  created_at: string;
  body: string;
}

const names = (i: ParentIssue) => i.labels.map((l) => l.name);

function line(k: SubIssue, ticket: number): string {
  const author = k.user?.login ?? '';
  const title = isTrusted(author) ? k.title : `(title not shown: written by ${author || 'unknown'})`;
  const notes = [`role: ${roleOf(names(k)) ?? 'none'}`];
  if (k.number === ticket) notes.push('this ticket');
  if (k.state === 'closed') notes.push(`closed ${(k.closed_at ?? '').slice(0, 10) || 'on an unknown date'}${k.state_reason ? ` as ${k.state_reason.replace(/_/g, ' ')}` : ''}`);
  return `- #${k.number}: ${title} (${notes.join(', ')})`;
}

/**
 * The `## Parent` section: `parent` null when the ticket has none. Every
 * closed sub-issue is listed (a parent holds at most the 100 context.ts
 * reads), newest first, so an earlier twin is never missed.
 */
export function parentSection(ticket: number, parent: ParentIssue | null, comments: Comment[], children: SubIssue[]): string {
  if (!parent) return `## Parent of #${ticket}\n\nNone: #${ticket} has no parent issue.`;
  const author = parent.user?.login ?? '';
  const trusted = comments.filter((c) => isTrusted(c.user?.login)).sort((a, b) => a.created_at.localeCompare(b.created_at));
  const issues = children.filter((k) => !k.pull_request);
  const open = issues.filter((k) => k.state === 'open').sort((a, b) => a.number - b.number);
  const closed = issues.filter((k) => k.state !== 'open').sort((a, b) => (b.closed_at ?? '').localeCompare(a.closed_at ?? '') || b.number - a.number);
  const list = (ks: SubIssue[]) => (ks.length ? ks.map((k) => line(k, ticket)).join('\n') : 'None');
  return [
    `## Parent #${parent.number}: ${parent.title}`,
    `The parent of #${ticket}, read by a workflow step (#419): its body holds the decisions this ticket inherits, and its sub-issues are the tickets already opened under it. Name one in a follow-up's \`existing: #<n>\` rather than opening a twin.`,
    `State: ${parent.state}. Labels: ${names(parent).join(', ') || 'none'}. Body by ${author || 'unknown'}.`,
    isTrusted(author) ? (parent.body ?? '').trim() || '(Empty body.)' : `(Body not shown: written by ${author || 'unknown'}.)`,
    `### Comments on #${parent.number} by ${PROJECT_MANAGER} or ${BOT} (${trusted.length}, oldest first)`,
    ...trusted.map((c) => `#### ${c.user!.login}, ${c.created_at}\n\n${c.body.trim()}\n`),
    `### Open sub-issues of #${parent.number} (${open.length})\n\n${list(open)}`,
    `### Closed sub-issues of #${parent.number} (${closed.length}, newest first)\n\n${list(closed)}`,
  ].join('\n\n');
}
