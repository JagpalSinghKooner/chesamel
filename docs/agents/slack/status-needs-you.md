# The Project Manager's Slack Approve on the status issue

Ticket #957, a follow-up from #951. Settled by the Project Manager on 8 Dec 2026.

Some Slack requests' pull requests wait for the Project Manager's own **Approve** press in Slack, besides the Requester's (#951, Q2 on #19). These are `design`, `layout` and `seo` changes, any change in a `strict` request, and a ticket with no change kind recorded. The `Policy check` holds such a pull request with the approval-only rule `slack-pm-approval`.

The pinned "Site Agent status" issue lists the pull request under **Needs you**:

> - #77 Warmer about page: your Approve in Slack (request #40's thread), waiting since 8 Dec, 09:30 UTC

`#77` links the pull request and `#40` links the Slack request.

## When it is listed

`slackPmWait()` in `.github/agents/status-rules.ts` decides it. A pull request is listed when all three of these hold:

1. The newest `Policy check` on its head is an approval-only failure that names `slack-pm-approval`. The Requester's press may still be waiting too, and a risky path may be waiting too. A risky path is also listed separately as "your Approve in #web-pm (your list)", from its own `Policy check` wait; since #1046 one press of theirs clears both (`docs/agents/slack/pm-list-approve.md`).
2. The Preview of that head has been posted in the request's thread. This is `chesamel-bot`'s `<!-- slack-preview: <sha> -->` comment on the pull request. Before that there is no button to press.
3. No record of the Project Manager's Approve exists for that head yet. That record is `<!-- slack-approved-pm: <sha> -->`, read with `pmApprovedBy()`.

"Waiting since" is when the Preview was posted, so a re-run changes nothing (Q116).

## When it drops off

- **The Project Manager presses Approve.** The record appears on the pull request, and the next status run drops the line. It does not wait for the `Policy check` to run again.
- **The pull request closes.** Only open pull requests are read.
- **A new head is pushed.** The new head needs its own Preview before it is listed again.

## API calls

The status job already reads each open pull request's check runs, and caches them. Only a pull request whose `Policy check` names `slack-pm-approval` costs one more call: one GraphQL query for its newest 100 comments (`slackPmRequest()` decides that first). A failed read leaves that pull request out for one run and never stops the rewrite. Every other pull request costs nothing extra.

Tests: `tests/site-agents-status-slack-approve.spec.ts`.
