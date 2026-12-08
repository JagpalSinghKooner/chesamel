// #1008: after a merge, which open pull requests that now conflict with `main`
// get their ticket's Role in `rebase` mode (merge `main`, never force-push,
// Q9). Before #1008 only `agent-pr` pull requests did; now every open pull
// request by chesamel-bot does too (the local window's parallel builds,
// ADR-0017), when its ticket has one `role:` label for a Role that opens pull
// requests. dispatch.ts's `conflicts()` reads GitHub and starts the run.

import { AGENT_PR, BOT, prRole, roleOf, ticketOf } from './engine.ts';

export interface ClashPull {
  number: number;
  user: { login: string } | null;
  body: string | null;
  head: { ref: string };
  labels: { name: string }[];
}

/** Looked at after a merge: an `agent-pr` pull request (as before) or any by chesamel-bot. Never the Project Manager's own. */
export const clashCandidate = (p: ClashPull): boolean => p.labels.some((l) => l.name === AGENT_PR) || p.user?.login === BOT;

export type ClashPlan = { start: true; ticket: number; role: string } | { start: false; why: string };

/**
 * What a conflicting candidate gets: its ticket's Role in `rebase` mode, or
 * why it's left for the Project Manager. `ticketLabels` is null when there is
 * no ticket to read. The Role's run finds its pull request by its `<ticket>-`
 * branch, so a branch named otherwise is left too.
 */
export function clashRebase(p: Pick<ClashPull, 'number' | 'body' | 'head'>, ticketLabels: string[] | null): ClashPlan {
  const ticket = ticketOf(p.body, p.head.ref);
  if (!ticket) return { start: false, why: `#${p.number} conflicts but names no ticket; left for the Project Manager` };
  if (!p.head.ref.startsWith(`${ticket}-`))
    return { start: false, why: `#${p.number} conflicts, but its branch isn't \`${ticket}-…\`, which the Role's run looks for; left for the Project Manager` };
  const role = prRole(ticketLabels ?? []);
  if (!role) {
    const which = roleOf(ticketLabels ?? []);
    return {
      start: false,
      why: `#${p.number} conflicts, but #${ticket} hasn't one \`role:\` label for a Role that opens pull requests${which ? ` (${which})` : ''}; left for the Project Manager`,
    };
  }
  return { start: true, ticket, role };
}
