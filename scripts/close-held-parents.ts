// #983, a follow-up from #948: since #948 (ADR-0016 decision 41) a `parked`
// follow-up never holds its split parent open, and closeSplitParent() closes
// the parent once its last unparked child closes. A parent that was already
// held open only by parked follow-ups when #948 merged has no unparked child
// left to close, so no event ever closes it. This one-off closes each one by
// parentDone(), the rule closeSplitParent() uses: a comment saying why (which
// closeSplitParent() doesn't post: here no child's close explains it), closed
// as completed, then `request-done` through the entry point, as after-merge.ts fires it, so
// the Coordinator's whole-request check runs where it applies and the
// dispatcher fills. A parent that closes here can free its own parent, which
// closes after it (a parent closes with its last child, decision 40).
//
// Left alone: a parent with an open unparked child, one with no closed child
// (parentDone()), one whose children are all closed with none parked (not
// what #948 changed), and, unlike closeSplitParent(), one being worked
// (`in-progress` or `claimed`), since no child's close says its work is done.
// Safe to run again: the comment is posted once (its marker), and a parent
// already closed isn't read.
//
// Run by hand from the local window. A dry run by default, read-only, so the
// reader token does:
//
//   GITHUB_REPOSITORY=JagpalSinghKooner/chesamel GITHUB_TOKEN=$(node scripts/bot-token.mjs --reader) node scripts/close-held-parents.ts
//
// and, once the list is right, as chesamel-bot:
//
//   GITHUB_REPOSITORY=JagpalSinghKooner/chesamel GITHUB_TOKEN=$(node scripts/bot-token.mjs) node scripts/close-held-parents.ts --apply

import { pathToFileURL } from 'node:url';
import { BOT, EVENT_TYPE, IN_PROGRESS, PARKED, parentDone, type Payload } from '../.github/agents/engine.ts';
import type { Client } from '../.github/agents/parent-close.ts';

/** An issue as the rule reads it: its state, its labels and its sub-issues' numbers. */
export interface Node {
  number: number;
  open: boolean;
  labels: string[];
  children: number[];
}

/** A parent the rule closes, and the parked follow-ups it leaves open. */
export interface Held {
  number: number;
  parked: number[];
}

const WORKED = [IN_PROGRESS, 'claimed'];
export const MARKER = '<!-- close-held-parents: #983 -->';

/**
 * The open parents held open only by parked follow-ups, children before their
 * parents. A parent closed here counts as a closed child of its own parent.
 */
export function heldParents(nodes: Map<number, Node>): Held[] {
  const closing = new Set<number>();
  const out: Held[] = [];
  const isOpen = (n: number) => (nodes.get(n)?.open ?? false) && !closing.has(n);
  const isParked = (n: number) => nodes.get(n)?.labels.includes(PARKED) ?? false;
  for (let changed = true; changed; ) {
    changed = false;
    for (const p of [...nodes.values()].sort((a, b) => a.number - b.number)) {
      if (!isOpen(p.number) || !p.children.length || p.labels.some((l) => WORKED.includes(l))) continue;
      if (!p.children.every((c) => nodes.has(c))) continue;
      const children = p.children.map((c) => ({ open: isOpen(c), parked: isParked(c) }));
      if (!parentDone(children)) continue;
      const parked = p.children.filter((c) => isOpen(c) && isParked(c));
      // #948's gap: held by a parked follow-up, or freed by a child that closes here.
      if (!parked.length && !p.children.some((c) => closing.has(c))) continue;
      closing.add(p.number);
      out.push({ number: p.number, parked });
      changed = true;
    }
  }
  return out;
}

interface Listed {
  number: number;
  state: 'open' | 'closed';
  labels?: { name: string }[];
  pull_request?: unknown;
  sub_issues_summary?: { total?: number };
}

const toNode = (i: Listed, children: number[] = []): Node => ({ number: i.number, open: i.state === 'open', labels: (i.labels ?? []).map((l) => l.name), children });

export const closeComment = (h: Held) =>
  `${MARKER}\nClosed: every open sub-issue is a \`${PARKED}\` follow-up (${h.parked.map((n) => `#${n}`).join(', ') || 'none left, its last one closed with it'}), and a parked follow-up never holds its parent (#948, ADR-0016 decision 41). This was already held open only by them when #948 merged, so no event closed it (#983). The parked follow-ups stay open on their own.`;

const say0 = (line: string) => console.log(line);

/** Reads every open parent and its sub-issues, then lists (dry run) or closes (`apply`) the held ones. */
export async function closeHeldParents(gh: Client, { apply, say = say0 }: { apply: boolean; say?: (line: string) => void }): Promise<Held[]> {
  const nodes = new Map<number, Node>();
  const parents = (await gh.all<Listed>('/issues?state=open', 1000)).filter((i) => !i.pull_request && (i.sub_issues_summary?.total ?? 0) > 0);
  for (const p of parents) {
    const children = await gh.all<Listed>(`/issues/${p.number}/sub_issues`, 100);
    nodes.set(p.number, toNode(p, children.map((c) => c.number)));
    for (const c of children) if (!nodes.has(c.number)) nodes.set(c.number, toNode(c));
  }
  const held = heldParents(nodes);
  if (!held.length) {
    say('No open parent is held only by parked follow-ups.');
    return held;
  }
  for (const h of held) {
    const why = h.parked.length ? `open sub-issues all parked: ${h.parked.map((n) => `#${n}`).join(', ')}` : 'its last open sub-issues close here';
    if (!apply) {
      say(`Would close #${h.number} (${why})`);
      continue;
    }
    const comments = await gh.all<{ body?: string }>(`/issues/${h.number}/comments`, 1000);
    if (!comments.some((c) => c.body?.includes(MARKER))) await gh.post(`/issues/${h.number}/comments`, { body: closeComment(h) });
    await gh.post(`/issues/${h.number}`, { state: 'closed', state_reason: 'completed' }, 'PATCH');
    const payload: Payload = { kind: 'request-done', ticket: h.number, actor: BOT, message: 'held open only by parked follow-ups (#983)' };
    await gh.post('/dispatches', { event_type: EVENT_TYPE, client_payload: payload });
    say(`Closed #${h.number} (${why}) and fired request-done`);
  }
  if (!apply) say('Dry run: nothing changed. Run again with --apply to close them.');
  return held;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // github.ts needs GITHUB_TOKEN and GITHUB_REPOSITORY when it loads, so only here.
  const { api, all, post } = await import('../.github/agents/github.ts');
  await closeHeldParents({ api, all, post }, { apply: process.argv.includes('--apply') });
}
