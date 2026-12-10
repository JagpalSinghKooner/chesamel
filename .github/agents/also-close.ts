// #1029: a merged agent pull request may name more tickets than its one
// `Ticket:` line, on an `Also:` line beside it (`alsoTicketsOf()` in engine.ts).
// #1003 named #964 and, on such a line, #965; the after-merge closed #964 and
// left #965 open, because it read only the `Ticket:` line. after-merge.ts now
// closes each of them too, the way it closes the ticket: the pull request's
// handoff posted on it and each open ticket it unblocks (once, by marker),
// `in-progress` off, closed as completed. Its split parent is then checked by
// closeSplitParent(), in after-merge.ts, once every named ticket is closed.
//
// #1174 (security review #1134, finding M5): an `Also:` line could close any
// issue, the pause switch or a production-red issue included. Now a number is
// closed only when it is an open issue with exactly one `role:` label under the
// merged ticket's own parent, carrying none of REFUSED_LABELS. Every check runs
// before any write, so a refused number gets none: no handoff, no label change,
// no close, and its parent is never checked through it. Each refused number
// goes to `refuse`, which after-merge.ts lists in its step summary.
//
// It takes the GitHub client as an argument rather than importing github.ts,
// so tests/site-agents-also-tickets.spec.ts runs it against an in-memory GitHub.

import { IN_PROGRESS, PAUSED, PRODUCTION_RED, handoffComment, roleOf } from './engine.ts';
import type { Client } from './parent-close.ts';

interface Issue {
  number: number;
  title: string;
  state: 'open' | 'closed';
  labels?: { name: string }[];
  pull_request?: unknown;
}

const status = (e: unknown) => (e as { status?: number }).status;

/**
 * Labels that make an `Also:` number refused (#1174): the queue's switches and
 * the alert and dashboard issues, which only the Project Manager closes.
 * `consolidation-failed`, `watch-failed` and `status` are written out rather than
 * imported, so this file keeps to engine.ts (consolidation-rules.ts' ALERT_LABEL,
 * watch-rules.ts' WATCH_FAILED and status.ts' label say the same).
 */
export const REFUSED_LABELS: readonly string[] = [PAUSED, PRODUCTION_RED, 'consolidation-failed', 'watch-failed', 'status', 'security'];

const parentOf = (gh: Client, n: number) =>
  gh.api<{ number: number }>(`/issues/${n}/parent`).then(
    (p) => p.number,
    (e) => {
      if (status(e) === 404) return null;
      throw e;
    },
  );

/** Why `issue` may not be closed from the merged ticket's `Also:` line, or null when it may (#1174). */
async function refusal(gh: Client, issue: Issue | null, parent: number | null): Promise<string | null> {
  if (!issue) return "isn't an issue here";
  if (issue.pull_request) return 'is a pull request, not a ticket';
  if (issue.state !== 'open') return 'is already closed';
  const names = (issue.labels ?? []).map((l) => l.name);
  const bad = names.filter((l) => REFUSED_LABELS.includes(l));
  if (bad.length) return `carries ${bad.map((l) => `\`${l}\``).join(', ')}`;
  if (!roleOf(names)) return "hasn't exactly one `role:` label";
  if (parent === null) return 'the merged ticket has no parent to share';
  const own = await parentOf(gh, issue.number);
  if (own !== parent) return own === null ? `has no parent (the merged ticket's is #${parent})` : `is under #${own}, not the merged ticket's parent #${parent}`;
  return null;
}

/**
 * #1056: why ticket `n` may not be closed from `ticket`'s `Also:` line, or null
 * when it may: the same #1174 checks closeAlsoTickets() makes, for the
 * Coordinator's watch (watch-apply.ts), which closes a merged ticket left open.
 */
export async function alsoRefusal(gh: Client, n: number, ticket: number): Promise<string | null> {
  const issue = await gh.api<Issue>(`/issues/${n}`).catch((e) => {
    if (status(e) === 404) return null;
    throw e;
  });
  return refusal(gh, issue, await parentOf(gh, ticket));
}

/** The same marker after-merge.ts puts on the ticket's own handoff, so a re-run posts none twice. */
export const handoffMark = (ticket: number, pr: number) => `<!-- handoff: #${ticket} via pull request #${pr} -->`;

/**
 * Closes each ticket an `Also:` line named, with the handoff, when it is an
 * open Role ticket under `o.ticket`'s parent (#1174). Returns the tickets it
 * closed; every other number (all of them when `o.ticket` is missing) is passed to `o.refuse` with the reason, untouched.
 */
export async function closeAlsoTickets(
  gh: Client,
  also: number[],
  o: { ticket?: number; pr: number; prUrl: string; handoff: string; refuse?: (n: number, reason: string) => void },
  say: (line: string) => void = console.log,
): Promise<number[]> {
  const closed: number[] = [];
  // No merged ticket given means no parent to share, so every number is refused.
  const parent = also.length && o.ticket ? await parentOf(gh, o.ticket) : null;
  for (const n of also) {
    const issue = await gh.api<Issue>(`/issues/${n}`).catch((e) => {
      if (status(e) === 404) return null;
      throw e;
    });
    const why = await refusal(gh, issue, parent);
    if (why || !issue) {
      say(`#${n} on the Also: line ${why}: left alone`);
      o.refuse?.(n, why ?? "isn't an issue here");
      continue;
    }
    const comment = handoffComment(n, issue.title, o.prUrl, o.handoff);
    const mark = handoffMark(n, o.pr);
    const unblocks = (await gh.all<Issue>(`/issues/${n}/dependencies/blocking`, 200)).filter((i) => i.state === 'open');
    for (const t of [n, ...unblocks.map((i) => i.number)]) {
      const comments = await gh.all<{ body: string }>(`/issues/${t}/comments`, 1000);
      if (comments.some((c) => c.body.includes(mark))) continue;
      await gh.post(`/issues/${t}/comments`, { body: `${mark}\n${comment}` });
      say(`Posted #${n}'s handoff on #${t}`);
    }
    if ((issue.labels ?? []).some((l) => l.name === IN_PROGRESS)) {
      await gh.post(`/issues/${n}/labels/${encodeURIComponent(IN_PROGRESS)}`, undefined, 'DELETE').catch((e) => {
        if (status(e) !== 404) throw e; // already gone
      });
    }
    await gh.post(`/issues/${n}`, { state: 'closed', state_reason: 'completed' }, 'PATCH');
    say(`Closed #${n}, named on the Also: line`);
    closed.push(n);
  }
  return closed;
}
