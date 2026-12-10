# Undo one live change from `#web-pm`

#970, ADR-0016 decisions 33 and 34 (Q14, Q17), Pre-settled on #970.

The Project Manager can take back one Slack change that is already live. It is never automatic and never skips a check. The whole-site rollback stays for a red production check only.

## How it runs

1. **It's live.** Once production passes on a Slack request's merged pull request, `production-check.yml`'s `live` job (`slack-live.ts`) tells the request's thread, as before (#953). It also posts one `live` item in `#web-pm` (`liveItem()` in `.github/agents/slack-undo.ts`). The item links the pull request and carries an **Undo** button valued `<pull request>:<merge commit>`.
2. **Undo.** The Project Manager presses Undo, or types `undo` alone in the item's thread. A sentence that only mentions undo is an answer and gets copied as usual. Anyone else's press is only recorded (`pmStep()`). The `slack` job (`slack-undo-run.ts`, registered in `PM_BUTTONS` and `PM_THREAD_COMMANDS`) then does three things:
   - opens one undo ticket with the original ticket's `role:` label, as `chesamel-records` (#1248, `openUndoTicket()` in `slack-records.ts`);
   - records it on the merged pull request straight away (`<!-- slack-undo-ticket: <n> -->`), as `chesamel-records`, so a second press only points to that ticket. A note by anyone else, `chesamel-bot` included, doesn't count (`undoTicketOf()`);
   - adds `ready-for-agent` last, as `chesamel-bot`, and tells the thread.

   Without `chesamel-records`' token nothing is opened and the `slack` job fails, saying so; it never falls back to `chesamel-bot`.

   Only an undo ticket `chesamel-records` opened is an undo (`trustedUndoOf()` in `.github/policy/slack-undo.ts`, and in its byte-for-byte copy `.github/agents/slack-undo-mark.ts`, which `engine.ts` loads in jobs that check out `.github/agents` alone). Every reader below uses that test. The dispatcher, the Role's context and the Reviewer's context take such a ticket as trusted, as if `chesamel-bot` wrote it (`isTrustedTicket()` in `engine.ts`); nothing else `chesamel-records` writes is.

   The undo ticket names no file path, so a later merge never marks it `stale` (#633) while it waits for a slot.

   Nothing is opened in three cases, and each gets a reply: the pull request isn't merged, it was merged as a different commit, or its ticket doesn't have exactly one Role.
3. **The reverse.** The undo ticket's first line is `<!-- slack-undo: pr=<n> sha=<merge commit> thread=<item ts> -->` (`.github/policy/slack-undo.ts`). Its Settled decisions tell the Role:
   - run `git revert --no-edit <sha>` (with `-m 1` for a two-parent merge) and change nothing else;
   - if the revert hits a conflict, abort it, add `needs-human` and name the conflicting files.

   The undo ticket isn't a sub-issue of the Slack request. So the Requester's Approve, the Coordinator's `pr-check` and the chain rule (#962) don't apply to it.
4. **Approval.** The `Policy check` makes the undo's pull request wait as `slack-pm-approval` (approval only) for the Project Manager's own Approve press on its head. That press leaves the `slack-approved-pm` record (#951). Neither a green `Agent review` nor their GitHub approval stands in for it. Since #1046 (ADR-0018) the same press also clears their list (`PM_ONLY_PATHS`), and the item names what it touches there (`docs/agents/slack/pm-list-approve.md`). Since #1248 the `Policy check` reads the marker only from a ticket `chesamel-records` opened; elsewhere it marks no undo. After each verdict, `review.yml`'s `web-pm` job (`slack-pm-post.ts MODE=pr`, `undoWaiting()`) posts the pull request in `#web-pm` with **Approve**. It posts once per head, whether or not the pull request touches their list, and not after their press. That job now has Issues read.
5. **Undone, now live.** Once production passes on the undo's merge, `slack-live.ts` writes a record on the undo's pull request (`<!-- slack-undone: <sha> -->`) and then posts "Undone, now live" (`tellUndone()`). It posts it in two places (the Project Manager, 8 Dec):
   - the original item's thread in `#web-pm`;
   - the Slack request's own thread, when the undone change came from one (its ticket's parent is a `slack-request` that `chesamel-records` wrote, #1247).

   It finds that thread before writing the record, so a failed read leaves nothing told and the next passing check tries again. It tells each thread once, and only for an undo ticket that `chesamel-records` opened. An undo gets no `live` item of its own, so there's no undo of an undo.

Tests: `tests/site-agents-slack-undo.spec.ts`.
