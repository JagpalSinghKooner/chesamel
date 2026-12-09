# One more Needs changes after a restart (#974)

Settled by the Project Manager on 8 Dec 2026 (#974, a follow-up from #952): yes.

## The rule

A Slack request's second Needs changes, counted across all its pull requests, goes to the Project Manager (#952, Q3 on #19): `needs-human` on the request and its open pull requests, and the thread is told.

After the Project Manager restarts that request, the Requester gets exactly one more Needs changes round. Its reply is copied, recorded in the Role's Diary and starts a fix round, as the first one did. The next Needs changes after that goes to the Project Manager again. Each further restart allows one more round in the same way.

Until the Project Manager restarts it, every Needs changes press on the request goes to them too.

## What counts as the restart

The Project Manager restarts a request the usual way: a comment from their own account, or taking `needs-human` off. Either way the dispatcher's `restart()` (`.github/agents/dispatch.ts`) takes `needs-human` off the request. So a request counts as restarted once its last Needs changes went to the Project Manager and it no longer carries `needs-human`.

A restart made while the queue is paused (#632) leaves `needs-human` on until resume, so presses still go to the Project Manager until then.

## Where it is counted

All in `.github/agents/slack-approval.ts`, read by `previewClick()` in `.github/agents/slack-receive.ts` (and `restart()` in `dispatch.ts`) from chesamel-records' press records on the request, never chesamel-bot's comments (#1131, `records.md`):

- `changesSinceRestart()`: the Needs changes presses since the last one that went to the Project Manager (marked `CHANGES_ESCALATED_MARK`), or all of them when none has. `previewStep()` escalates when it reaches `MAX_NEEDS_CHANGES` (1).
- `changesWithPm()`: the last press went to the Project Manager and `needs-human` is still on the request. `previewStep()` then escalates every press.

Presses that went to the Project Manager while it waited for the restart don't use up the round: the count starts again from the last of them.

`needs-human` on a request for another reason (a cap, say) never sends its first Needs changes to the Project Manager.

## The extra round really runs

- **The pull requests are freed.** The press that went to the Project Manager put `needs-human` on the request's open pull requests too. When they restart the request, `restart()` in `.github/agents/dispatch.ts` also takes `needs-human` off those pull requests (`restartReleasesPulls()`: only when the request's last press went to them). The extra round's fix run then turns auto-merge back on, as every fix run does (#577).
- **The same Preview takes the extra round.** The reply to the press that went to the Project Manager is still copied onto the pull request, but it sent nothing back, so it carries a second marker, `<!-- slack-needs-changes-kept -->`. `changesSentOn()` ignores such a reply, so after the restart a Needs changes press on that same head starts the extra round instead of getting "That has already gone back to be changed". If the restart came before that reply, the press doesn't ask again for the Project Manager; it starts the extra round. The kept marker never reaches the Diary or the fix run (`changesFeedback()`).

Tests: `tests/site-agents-slack-restart-round.spec.ts`.
