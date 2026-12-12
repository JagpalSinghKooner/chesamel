// Undo from #web-pm for a merge that broke the agents (#1293, ADR-0020
// decision 5): the rules and words, plain logic with no network.
//
// 1. A failed canary's #web-pm message (canary-watch.ts, #1290), and later a
//    breaker trip's (#1292), carries one Undo button (breakerMessage()),
//    valued `<merged pull request>:<merge commit>:<breaker issue>`.
// 2. Only the Project Manager's press counts (slack-pm.ts pmStep()); anyone
//    else's is recorded only. The `slack` job (agent-undo-run.ts) opens one
//    undo ticket as chesamel-records, labelled `role:harness-developer`, whose
//    first line is #970's `slack-undo` marker (so the Policy check, the
//    #web-pm Approve item and "Undone, now live" treat it as #970's undo
//    does) and whose second line is this file's `agent-undo` marker, naming
//    the breaker issue. Its note on the merged pull request is the press
//    record, so a second press only points to the undo already started. Then
//    it starts role-harness-developer.yml in mode `undo` for the ticket. It
//    never adds `ready-for-agent`: the fill is held while the breaker is open.
// 3. Mode `undo` runs no model: agent-undo-revert.ts runs `git revert
//    --no-edit <sha>` (`-m 1` for a two-parent merge) on `<n>-undo-<sha7>` and
//    writes the pull request's title and body, whose first line names the
//    reverted commit and the press record (undoPrMark()). The push job pushes
//    it with chesamel-maintainer's key and opens it as chesamel-bot.
// 4. A conflicting revert is aborted: nothing is pushed, the item's thread
//    says which files conflict, the breaker issue gets a comment, and the undo
//    ticket closes (agent-undo-tell.ts, in the push job).
//
// Tests: tests/site-agents-agent-undo.spec.ts.

import { undoMark, type Undo } from './slack-undo-mark.ts';
import { UNDO_TICKET_MARK } from './slack-undo.ts';
import { ghSafe } from './slack-summary.ts';

/** The one Role an agent undo ticket carries: no other Role builds it, and no model does. */
export const AGENT_UNDO_ROLE = 'role:harness-developer';
/** The Role workflow and its mode that make the revert. */
export const AGENT_UNDO_WORKFLOW = 'role-harness-developer.yml';
export const AGENT_UNDO_MODE = 'undo';

const SHA = /^[0-9a-f]{40}$/;

/** The Undo button's value: `<merged pull request>:<merge commit>:<breaker issue>`. */
export function agentUndoValue(o: { pr: number; sha: string; breaker: number }): string {
  if (!Number.isInteger(o.pr) || o.pr < 1 || !Number.isInteger(o.breaker) || o.breaker < 1) throw new Error(`bad Undo value ${JSON.stringify(o)}`);
  if (!SHA.test(o.sha)) throw new Error(`bad merge commit ${JSON.stringify(o.sha)}`);
  return `${o.pr}:${o.sha}:${o.breaker}`;
}
export function parseAgentUndoValue(v: string): { pr: number; sha: string; breaker: number } | null {
  const m = v.match(/^([1-9]\d*):([0-9a-f]{40}):([1-9]\d*)$/);
  return m ? { pr: Number(m[1]), sha: m[2], breaker: Number(m[3]) } : null;
}

/** The action id of the breaker item's Undo (kept equal to slack-pm.ts PM_ACTION.agentUndo by the spec). */
export const AGENT_UNDO_ACTION = 'web_pm_agent_undo';

/**
 * The breaker's #web-pm message: its text as before, and, when the merge has a
 * pull request, one Undo button for it. The Slack text stays the
 * notification's fallback.
 */
export function breakerMessage(o: { text: string; issue: number; pull: number | null; sha: string }): { text: string; blocks: unknown[] } {
  const tail = o.pull
    ? `\nPress Undo to take back pull request #${o.pull}: a script with no model opens a pull request that reverts it exactly, which waits for your Approve here.`
    : '\nThis merge names no pull request, so it has no Undo here: revert it on GitHub.';
  const text = `${o.text}${tail}`;
  const blocks: unknown[] = [{ type: 'section', text: { type: 'mrkdwn', text } }];
  if (o.pull)
    blocks.push({
      type: 'actions',
      block_id: `web_pm_breaker_${o.issue}`,
      elements: [{ type: 'button', action_id: AGENT_UNDO_ACTION, text: { type: 'plain_text', text: 'Undo' }, value: agentUndoValue({ pr: o.pull, sha: o.sha, breaker: o.issue }), style: 'danger' }],
    });
  return { text, blocks };
}

// ---------------------------------------------------------------- the undo ticket

/** The undo ticket's second line: which breaker issue it answers. */
export const agentUndoMark = (o: { breaker: number }) => {
  if (!Number.isInteger(o.breaker) || o.breaker < 1) throw new Error(`bad breaker ${JSON.stringify(o.breaker)}`);
  return `<!-- agent-undo: breaker=${o.breaker} -->`;
};
const AGENT_MARK = /^<!-- agent-undo: breaker=([1-9]\d*) -->$/;

/** The breaker an agent undo ticket names on its second line, or null (a #970 undo, or anything else). */
export function agentUndoOf(body: string | null | undefined): { breaker: number } | null {
  const second = (body ?? '').replace(/\r\n/g, '\n').split('\n')[1] ?? '';
  const m = second.match(AGENT_MARK);
  return m ? { breaker: Number(m[1]) } : null;
}

/** The undo ticket chesamel-records opens on the Project Manager's press. */
export function agentUndoTicket(o: Undo & { title: string; breaker: number; by: string }): { title: string; body: string } {
  const title = o.title.replace(/\s+/g, ' ').trim().slice(0, 200);
  return {
    title: `Undo #${o.pr}: ${title}`,
    body: [
      undoMark(o),
      agentUndoMark(o),
      '## Parent',
      '',
      `The breaker #${o.breaker} holds the queue after pull request #${o.pr}. The Project Manager (${ghSafe(o.by)}) pressed Undo on its item in #web-pm (ADR-0020 decision 5, #1293).`,
      '',
      '## What to build',
      '',
      `The exact reverse of pull request #${o.pr}, as its own pull request, made by \`role-harness-developer.yml\` in mode \`undo\` with no model.`,
      '',
      '## Settled decisions',
      '',
      `- **No model builds it** (#1293): \`git revert --no-edit ${o.sha}\` (\`-m 1\` for a two-parent merge), and nothing else.`,
      `- **A conflict pushes nothing:** the revert is aborted, the item's thread in #web-pm names the conflicting files, #${o.breaker} gets a comment, and this ticket closes.`,
      "- **It waits for the Project Manager's own Approve press** in #web-pm on its head (#951, #1046), as #970's undo does.",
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

/** The press record on the merged pull request (#970's note, so either Undo sees the other): who pressed, and the ticket. */
export const agentUndoRecord = (o: { ticket: number; breaker: number; by: string }) =>
  `${UNDO_TICKET_MARK(o.ticket)}\nThe Project Manager (${ghSafe(o.by)}) pressed Undo on the breaker #${o.breaker}'s item in #web-pm: #${o.ticket} reverts this pull request with no model (ADR-0020 decision 5, #1293).`;

// ---------------------------------------------------------------- the revert's pull request

/** The undo branch: the ticket's number, then `undo-` and the commit's first 7 characters. */
export const undoBranch = (ticket: number, sha: string) => `${ticket}-undo-${sha.slice(0, 7)}`;

/** `git revert`'s arguments: `-m 1` for a merge commit with two parents, nothing more. */
export function revertArgs(sha: string, parents: number): string[] {
  if (!SHA.test(sha)) throw new Error(`bad merge commit ${JSON.stringify(sha)}`);
  return parents > 1 ? ['revert', '--no-edit', '-m', '1', sha] : ['revert', '--no-edit', sha];
}

/** The pull request's first line: the reverted merge commit and the press record. */
export const undoPrMark = (o: { sha: string; record: string }) => `<!-- agent-undo: sha=${o.sha} record=${o.record} -->`;
const PR_MARK = /^<!-- agent-undo: sha=([0-9a-f]{40}) record=(https:\/\/\S+) -->$/;
export function undoPrOf(body: string | null | undefined): { sha: string; record: string } | null {
  const m = (body ?? '').replace(/\r\n/g, '\n').split('\n')[0].match(PR_MARK);
  return m ? { sha: m[1], record: m[2] } : null;
}

/** The revert's pull request title and body (builder-push-rules.ts prProblem() needs `Ticket:` and `## Handoff`). */
export function undoPr(o: { ticket: number; title: string; pr: number; sha: string; parents: number; record: string; breaker: number }): { title: string; body: string } {
  const command = `git ${revertArgs(o.sha, o.parents).join(' ')}`;
  return {
    title: `${o.title.replace(/\s+/g, ' ').trim()} (#${o.ticket})`,
    body: [
      undoPrMark(o),
      '## For the Project Manager',
      '',
      `This takes back pull request #${o.pr} exactly as it was merged, after your Undo press on the breaker's item in #web-pm; a script made it, with no model. It merges only once you press Approve on it in #web-pm. If later work built on #${o.pr}, that work may break once this merges.`,
      '',
      `Ticket: #${o.ticket}`,
      '',
      `The exact reverse of pull request #${o.pr}'s merge commit \`${o.sha.slice(0, 7)}\`: \`${command}\`, run by \`role-harness-developer.yml\` in mode \`undo\` with no model step (#1293). Nothing else changes. The Project Manager's press is recorded at ${o.record}.`,
      '',
      '## Follow-ups',
      '',
      'None',
      '',
      '## Handoff',
      '',
      `**Landed:** pull request #${o.pr} (\`${o.sha.slice(0, 7)}\`) is taken back.`,
      '**Settled during work:** Nothing: no model ran.',
      `**Gotchas:** The breaker #${o.breaker} stays open until the Project Manager closes it or says "resume" in #web-pm.`,
      '**For the next ticket:** None.',
      '',
    ].join('\n'),
  };
}

// ---------------------------------------------------------------- what the people are told

const fileList = (files: string[]) => files.slice(0, 20).map((f) => `\`${f.replace(/`/g, "'")}\``).join(', ') + (files.length > 20 ? ` and ${files.length - 20} more` : '');

/** The undo ticket's comment on a conflict (the push job posts it). */
export const conflictComment = (o: { pr: number; sha: string; files: string[] }) =>
  `The revert of pull request #${o.pr} (\`${o.sha.slice(0, 7)}\`) hit a conflict in ${fileList(o.files)}, so it was aborted and nothing was pushed (#1293). A later change touched the same lines: take it back on GitHub by hand. This ticket closes.`;

/** The breaker issue's comment on a conflict. */
export const breakerConflictComment = (o: { pr: number; sha: string; ticket: number; files: string[] }) =>
  `Undo of pull request #${o.pr} (\`${o.sha.slice(0, 7)}\`) from #web-pm hit a conflict in ${fileList(o.files)}, so nothing was pushed and #${o.ticket} is closed (#1293). Revert it on GitHub by hand.`;

export const AGENT_UNDO_REPLY = {
  started: (pr: number, ticket: number) =>
    `Undoing pull request #${pr}: #${ticket} reverts it with no model. Its pull request waits for your Approve here; this thread is told if the revert conflicts.`,
  already: (pr: number, ticket: number, pull: number | null) =>
    pull ? `Pull request #${pr} is already being undone: #${ticket}, pull request #${pull}.` : `Pull request #${pr} is already being undone in #${ticket}; its pull request isn't open yet.`,
  notBreaker: (breaker: number) => `#${breaker} isn't a breaker issue, so nothing was undone.`,
  notMerged: (pr: number) => `Pull request #${pr} isn't merged, so there is nothing to undo.`,
  moved: (pr: number) => `Pull request #${pr} was merged as another commit than this item names, so nothing was undone. Please undo it on GitHub.`,
  notStarted: (ticket: number) => `#${ticket} is open, but its revert couldn't be started: run the Harness Developer workflow in mode undo for #${ticket} by hand.`,
  opened: (pr: number, pull: number) => `The revert of pull request #${pr} is pull request #${pull}. It waits for your Approve here.`,
  conflict: (pr: number, files: string[]) => `The revert of pull request #${pr} hit a conflict in ${fileList(files)}, so nothing was pushed. Please revert it on GitHub.`,
} as const;
