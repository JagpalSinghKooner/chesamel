// Undo one live change from #web-pm (#970, ADR-0016 decisions 33 and 34, Q14,
// Q17): the marker on the first line of an undo ticket, which the `slack` job
// opens as chesamel-records (#1248) when the Project Manager presses Undo on an
// "It's live" item (.github/agents/slack-undo-run.ts). Plain logic, no network.
// Kept byte-for-byte in two places (#1248, as slack-approved.ts, #978/#981):
// .github/policy/slack-undo.ts, which policy.yml checks out alone, so run.ts
// can read it, and .github/agents/slack-undo-mark.ts, which engine.ts imports,
// so the many jobs that check out .github/agents alone still load it.
//
//   <!-- slack-undo: pr=<merged pull request> sha=<its merge commit> thread=<the item's ts in #web-pm> -->
//
// The `Policy check` makes an undo's pull request wait for the Project
// Manager's own Approve press in Slack on its head (the #951 record,
// `slack-approved-pm`). #1248 (ADR-0019 decision 2, narrowed on #1131): every
// reader, the Policy check included, trusts the marker only on a ticket
// chesamel-records opened (trustedUndoOf()); on chesamel-bot's or anyone
// else's ticket it is plain text and marks no undo.

import { RECORDS_LOGIN } from './slack-approved.ts';

const SHA = /^[0-9a-f]{40}$/;
const TS = /^\d{6,}\.\d{1,9}$/;
const MARK = /^<!-- slack-undo: pr=([1-9]\d*) sha=([0-9a-f]{40}) thread=(\d{6,}\.\d{1,9}) -->$/;

export interface Undo {
  /** The merged pull request it undoes. */
  pr: number;
  /** That pull request's merge commit, which `git revert` takes back. */
  sha: string;
  /** The "It's live" item's thread in #web-pm, told "Undone, now live". */
  thread: string;
}

/** The undo ticket's first line. */
export function undoMark(u: Undo): string {
  if (!Number.isInteger(u.pr) || u.pr < 1) throw new Error(`bad pull request ${JSON.stringify(u.pr)}`);
  if (!SHA.test(u.sha)) throw new Error(`bad merge commit ${JSON.stringify(u.sha)}`);
  if (!TS.test(u.thread)) throw new Error(`bad thread ${JSON.stringify(u.thread)}`);
  return `<!-- slack-undo: pr=${u.pr} sha=${u.sha} thread=${u.thread} -->`;
}

/** The undo a ticket's body names on its first line, or null. */
export function undoOf(body: string | null | undefined): Undo | null {
  const first = (body ?? '').replace(/\r\n/g, '\n').split('\n')[0];
  const m = first.match(MARK);
  return m ? { pr: Number(m[1]), sha: m[2], thread: m[3] } : null;
}

/**
 * #1248: the undo an undo ticket names, only when chesamel-records opened it
 * (`author` its REST login, `chesamel-records[bot]`), else null. The one test
 * every reader of an undo ticket uses.
 */
export function trustedUndoOf(issue: { author: string | null | undefined; body?: string | null | undefined } | null | undefined): Undo | null {
  return issue?.author === RECORDS_LOGIN ? undoOf(issue.body) : null;
}
