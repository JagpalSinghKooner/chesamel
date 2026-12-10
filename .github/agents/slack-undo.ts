// Undo one live change from #web-pm (#970, ADR-0016 decisions 33 and 34, Q14,
// Q17, Pre-settled on #970): the rules and words, plain logic with no network.
// The network side is slack-undo-run.ts; the undo ticket's marker, which the
// `Policy check` reads too, is .github/policy/slack-undo.ts (its copy here,
// slack-undo-mark.ts, #1248).
//
// 1. Once production passed on a Slack request's change, slack-live.ts posts
//    an "It's live" item in #web-pm (liveItem(), kind `live`) carrying Undo.
// 2. Undo, or "undo" typed alone in that item's thread, by the Project
//    Manager only (pmStep()), opens one undo ticket as chesamel-records
//    (undoTicket(), #1248) with the original ticket's `role:` label, then
//    chesamel-bot adds `ready-for-agent` last. Never automatic: only their
//    press starts it. Every reader trusts the ticket and its note only from
//    chesamel-records (trustedUndoOf(), undoTicketOf()).
// 3. That Role builds `git revert` of the merge as its own pull request; a
//    conflict goes to `needs-human`. Every check runs as on any pull request.
// 4. After a green `Agent review`, review.yml's `web-pm` job puts the pull
//    request to the Project Manager with Approve (slack-pm-post.ts); the
//    `Policy check` waits for that press (the #951 record), plus their GitHub
//    approval for anything on their list.
// 5. Once production passed on the undo, slack-live.ts tells the item's
//    thread "Undone, now live", once (UNDONE_MARK on the undo's pull request).
//
// The whole-site rollback stays for a red production check only (Q17).

import { undoMark, type Undo } from './slack-undo-mark.ts';
import { RECORDS_LOGIN } from './slack-approved.ts';
import type { PmItem } from './slack-pm.ts';
import { ghSafe } from './slack-summary.ts';

/** "undo" typed alone (a full stop or an exclamation mark allowed): anything longer is an answer, copied as usual. */
export const isUndoCommand = (text: string) => /^\s*undo\s*[.!]?\s*$/i.test(text);

/** The "It's live" item for a Slack request's merged pull request, with Undo for its merge commit. */
export function liveItem(o: { pr: number; sha: string; title: string; request: number; repo: string }): PmItem {
  return { kind: 'live', number: o.pr, pr: true, title: o.title, repo: o.repo, sha: o.sha, text: `From Slack request #${o.request}.` };
}

/**
 * The record on the merged pull request, naming its undo ticket, so a second
 * press opens nothing. #1248: chesamel-records writes it (slack-records.ts),
 * and only its copy counts.
 */
export const UNDO_TICKET_MARK = (ticket: number) => `<!-- slack-undo-ticket: ${ticket} -->`;
const TICKET_MARK = /^<!-- slack-undo-ticket: ([1-9]\d*) -->$/;
/** The undo ticket chesamel-records already opened for a pull request, from its records, or null (#1248: chesamel-bot's copy never counts). */
export function undoTicketOf(comments: { user: { login: string } | null; body: string | null }[]): number | null {
  for (const c of comments) {
    const m = c.user?.login === RECORDS_LOGIN ? (c.body ?? '').replace(/\r\n/g, '\n').split('\n')[0].match(TICKET_MARK) : null;
    if (m) return Number(m[1]);
  }
  return null;
}
export const undoTicketRecord = (o: { ticket: number; by: string }) =>
  `${UNDO_TICKET_MARK(o.ticket)}\nThe Project Manager (${ghSafe(o.by)}) pressed Undo in #web-pm: #${o.ticket} builds the reverse of this pull request as its own pull request (ADR-0016 decision 34, #970).`;

/** The record on the undo's pull request once its thread was told, written before the Slack post so it is told once. */
export const UNDONE_MARK = (sha: string) => `<!-- slack-undone: ${sha} -->`;
export const toldUndone = (comments: { user: { login: string } | null; body: string | null }[], bot: string) =>
  comments.some((c) => c.user?.login === bot && /^<!-- slack-undone: [0-9a-f]{40} -->$/.test((c.body ?? '').split('\n')[0]));
export const undoneRecord = (o: { sha: string; checked: string; run: string; thread: string }) =>
  `${UNDONE_MARK(o.sha)}\nUndone, now live: production passed on \`${o.checked.slice(0, 7)}\` (${o.run}), so the Undo thread in #web-pm is told (ADR-0016 decision 34, #970).`;

export const UNDO_REPLY = {
  started: (pr: number, ticket: number) => `Undoing pull request #${pr}: #${ticket} builds its reverse as a new pull request. It passes every check and waits for your Approve in #web-pm; this thread is told when it is live.`,
  already: (pr: number, ticket: number) => `Pull request #${pr} is already being undone in #${ticket}.`,
  notMerged: (pr: number) => `Pull request #${pr} isn't merged, so there is nothing live to undo.`,
  moved: (pr: number) => `Pull request #${pr} was merged as another commit than this item names, so nothing was undone. Please undo it on GitHub.`,
  noRole: (pr: number) => `Pull request #${pr}'s ticket hasn't exactly one Role, so nobody can build its reverse. Please undo it on GitHub.`,
  notLive: 'Undo works in an "It\'s live" item\'s thread only, so nothing was undone or written.',
  /** `title` is the undo ticket's; its `Undo #<n>: ` prefix is dropped. */
  undone: (pr: number, title: string) => `Undone, now live: pull request #${pr} (${title.replace(/^Undo #\d+: /, '')}) is taken back on the website.`,
} as const;

/**
 * The undo ticket (Pre-settled on #970): the original ticket's Role builds a
 * plain `git revert` of the merge as a new pull request; a conflict goes to
 * `needs-human`; the Project Manager's Approve press merges it. Its first
 * line is the marker the `Policy check` and slack-live.ts read.
 */
export function undoTicket(o: Undo & { title: string; ticket: number; request: number | null; by: string }): { title: string; body: string } {
  const title = o.title.replace(/\s+/g, ' ').trim().slice(0, 200);
  const from = o.request ? `, from Slack request #${o.request}` : '';
  return {
    title: `Undo #${o.pr}: ${title}`,
    body: [
      undoMark(o),
      '## Parent',
      '',
      `Pull request #${o.pr} (ticket #${o.ticket}${from}) is live. The Project Manager (${ghSafe(o.by)}) pressed Undo on its "It's live" item in #web-pm (ADR-0016 decisions 33 and 34, #970).`,
      '',
      '## What to build',
      '',
      `The reverse of pull request #${o.pr}, as its own pull request: \`git revert --no-edit ${o.sha}\` on this ticket's branch from \`main\`, and nothing else.`,
      '',
      '## Settled decisions',
      '',
      `- **Only the reverse** (ADR-0016 decision 34, Pre-settled on #970): run \`git revert --no-edit ${o.sha}\` (\`git revert --no-edit -m 1 ${o.sha}\` if it is a merge commit with two parents) and change nothing else: no fix, no new work. Whatever #${o.pr} changed goes back, its changes-from-live row included.`,
      '- **A conflict goes to the Project Manager:** if `git revert` stops on a conflict, run `git revert --abort`, add `needs-human` to this ticket and comment naming the conflicting files. Never resolve a conflict by hand.',
      "- **Every check runs** (decision 34, Q14): nothing is skipped. The pull request waits for the Project Manager's own Approve press on its item in #web-pm on its head (the #951 record), plus their GitHub approval for anything on their list.",
      '- **Follow-ups:** None.',
      '',
      '## Live measurements',
      '',
      'None needed.',
      '',
      '## Approved deviations from live',
      '',
      'None.',
      '',
    ].join('\n'),
  };
}
