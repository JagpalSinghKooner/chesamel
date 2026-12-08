// #1029: a merged agent pull request may name more tickets than its one
// `Ticket:` line, on an `Also:` line beside it (`alsoTicketsOf()` in engine.ts).
// #1003 named #964 and, on such a line, #965; the after-merge closed #964 and
// left #965 open, because it read only the `Ticket:` line. after-merge.ts now
// closes each of them too, the way it closes the ticket: the pull request's
// handoff posted on it and each open ticket it unblocks (once, by marker),
// `in-progress` off, closed as completed. Its split parent is then checked by
// closeSplitParent(), in after-merge.ts, once every named ticket is closed.
//
// It takes the GitHub client as an argument rather than importing github.ts,
// so tests/site-agents-also-tickets.spec.ts runs it against an in-memory GitHub.

import { IN_PROGRESS, handoffComment } from './engine.ts';
import type { Client } from './parent-close.ts';

interface Issue {
  number: number;
  title: string;
  state: 'open' | 'closed';
  labels?: { name: string }[];
  pull_request?: unknown;
}

const status = (e: unknown) => (e as { status?: number }).status;

/** The same marker after-merge.ts puts on the ticket's own handoff, so a re-run posts none twice. */
export const handoffMark = (ticket: number, pr: number) => `<!-- handoff: #${ticket} via pull request #${pr} -->`;

/**
 * Closes each ticket an `Also:` line named, with the handoff. Returns the
 * tickets now closed (already closed ones included, so a re-run still checks
 * their parents); a pull request, or a number that isn't there, is skipped.
 */
export async function closeAlsoTickets(
  gh: Client,
  also: number[],
  o: { pr: number; prUrl: string; handoff: string },
  say: (line: string) => void = console.log,
): Promise<number[]> {
  const closed: number[] = [];
  for (const n of also) {
    const issue = await gh.api<Issue>(`/issues/${n}`).catch((e) => {
      if (status(e) === 404) return null;
      throw e;
    });
    if (!issue || issue.pull_request) {
      say(`#${n} on the Also: line isn't a ticket: left alone`);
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
    if (issue.state === 'open') {
      await gh.post(`/issues/${n}`, { state: 'closed', state_reason: 'completed' }, 'PATCH');
      say(`Closed #${n}, named on the Also: line`);
    }
    closed.push(n);
  }
  return closed;
}
