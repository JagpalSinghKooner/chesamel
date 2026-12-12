# Undo from `#web-pm` for a merge that broke the agents

#1293, ADR-0020 decision 5, settled on #1235 (Q5).

When a change to how agents run breaks them, no agent may be able to build its revert. So the Project Manager takes it back with one press, and a plain script makes the revert, with no model. It is never automatic: an outside outage of Claude or GitHub would otherwise undo a good change.

## How it runs

1. **The item.** A failed canary's message in `#web-pm` (`canary-watch.ts`, #1290) carries one **Undo** button for the merge it names, when that merge names its pull request (`breakerMessage()` in `.github/agents/agent-undo.ts`). The button is valued `<merged pull request>:<merge commit>:<breaker issue>`. The breaker trip's message (#1292) is meant to carry the same button.
2. **The press.** Only the Project Manager's press counts (`pmStep()`); anyone else's is recorded only. The `slack` job (`agent-undo-run.ts`, registered in `PM_BUTTONS`) checks three things. The breaker issue must be `chesamel-bot`'s, labelled `breaker` and naming the merge commit. The pull request must be merged as that commit. And it must have no undo already. Then:
   - it opens one undo ticket labelled `role:harness-developer`, as `chesamel-records`. Its first line is #970's marker (`<!-- slack-undo: pr=<n> sha=<merge commit> thread=<item ts> -->`, `docs/agents/slack/undo.md`), and its second line `<!-- agent-undo: breaker=<n> -->`;
   - it writes the press record on the merged pull request straight away, as `chesamel-records`: #970's note, `<!-- slack-undo-ticket: <n> -->`. A second press, from this item or #970's, only points to the ticket and its pull request;
   - it starts `role-harness-developer.yml` in mode `undo` for the ticket, with the job's own token (Actions write). It never adds `ready-for-agent`, since the fill is held while the breaker is open.

   Without `chesamel-records`' token nothing is opened, and the job fails saying so. A merge commit other than the item's, or a pull request not merged, gets a reply and opens nothing.
3. **The revert, no model.** Mode `undo` skips every model step. Its work job runs `agent-undo-revert.ts` from `main`'s checkout with its read-only token. The script checks that the ticket is `chesamel-records`' with both markers, and that the press record names it. Then it runs `git revert --no-edit <sha>` (`-m 1` for a two-parent merge) on `<n>-undo-<sha7>`, and nothing else. It writes the pull request's title and body. The body's first line, `<!-- agent-undo: sha=<merge commit> record=<press record's link> -->`, names the reverted commit and the press record. The existing push job pushes the branch with `chesamel-maintainer`'s key and opens the pull request as `chesamel-bot`, as for a build (`pushMode()` in `builder-push.ts`). Then `agent-undo-tell.ts` tells the item's thread its number.
4. **A conflict** aborts the revert and pushes nothing. The undo ticket gets a comment naming the conflicting files. The breaker issue gets a comment too, the item's thread is told the files, and the undo ticket closes as not planned. Then revert it on GitHub by hand.
5. **Approval.** The undo ticket carries #970's marker from `chesamel-records`, so everything #970's undo does applies unchanged. The `Policy check` makes the pull request wait as `slack-pm-approval` for the Project Manager's own Approve press on its head. After a green `Agent review`, `review.yml`'s `web-pm` job posts it in `#web-pm` with Approve (`undoWaiting()`). Once production passes on it, the item's thread is told "Undone, now live". Letting an exact revert merge without the Reviewer is #1294's.

The breaker issue stays open until the Project Manager closes it or says "resume" in `#web-pm`.

Tests: `tests/site-agents-agent-undo.spec.ts`.
