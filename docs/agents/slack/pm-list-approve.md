# The Project Manager's Approve for their own list

Ticket #1046, ADR-0018 decision 3 (decided by the Project Manager on 8 Dec 2026), amending ADR-0016 decision 15.

The Project Manager's **Approve** press in `#web-pm` counts as their approval for their own list too. Their list is `PM_ONLY_PATHS` in `.github/policy/policy.ts`: the gates, the Slack relay (`worker/**`), code that runs with secrets and the dependency files (#1160), URLs and redirects, and forms and HubSpot, plus a deleted or renamed page or content file. So they never need GitHub on a laptop to approve a pull request.

## The rule

- The press leaves the Project Manager's own record on the pull request: `<!-- slack-approved-pm: <sha> -->`, then "Approved in Slack by <first name>" (`webPmApprovalRecord()` in `.github/policy/slack-approved.ts`). Only `chesamel-records`' comment counts, never `chesamel-bot`'s (#1131, `records.md`).
- The `Policy check` reads it back with `pmApprovedBy()` as `slackPmApproved`. On the head it names, it clears a `risky-path` wait exactly as their approving review on that head does (`evaluate()` in `policy.ts`). It still clears every wait outside their list too, as it has since #865.
- It counts only on the head it was posted for. A new push needs a fresh post and a fresh press.
- Their GitHub approval on the head keeps working.
- The same record comes from their press on a Slack request's Preview (#951), so that press clears their list too.
- Only the Slack member ID marked `Project Manager` in `.github/policy/people.json` can make the record. Anyone else's press gets the existing private note.
- Still never cleared by any approval: production-red, AI attribution, a missing Requester line or quote, and `slack-chain`.
- `run.ts` reads the pull request's comments for the record only when every wait left is one the press clears (`onlyWaitsOnPmPress()` in `.github/policy/reuse.ts`), their list now included.

## The `#web-pm` item

After each verdict, `review.yml`'s `web-pm` job runs `slack-pm-post.ts MODE=pr`. A pull request with a green `Agent review` that touches their list, and has no approval of theirs on the head, is posted once per head as a `pr-waiting` item with **Approve** for that head (`approveSha`). The same goes for a Slack request's change put to them by `pr-check-apply.ts` with its Preview, and for an undo (#970).

What the item shows (`pmListOf()` and `pmItemMessage()` in `.github/agents/slack-pm.ts`):

- the pull request body's `## For the Project Manager` section, quoted, up to the next heading or its `Ticket:` line;
- with no such section, the files on their list it touches (at most 10 named, then "and n more").

The item says the press counts for their list too. Nothing tells them to approve on GitHub: not the item, not the Approve reply in `#web-pm`, not the Preview post or its Approve reply in a Slack request's thread (`waitsText()` and `approvedText()` in `slack-approval.ts`), and not the people-list or skills-update posts.

## The status issue

A pull request whose `Policy check` waits only for their approval on their list is listed under **Needs you** as "your Approve in #web-pm (your list)" (`NEEDS_YOU_WHAT` in `.github/agents/status-rules.ts`).

## Not changed here

- GitHub's ruleset setting that requires a code-owner review, turned off by ticket #1050. #1049 removed the code-owner list, so the `Policy check` is the one place the Project Manager's list is enforced.
- Lesson pull requests merge once every Lesson has an answer: ticket #1048, `docs/agents/slack/lesson-auto-merge.md`.

Tests: `tests/site-agents-slack-pm-list-approve.spec.ts`.

## Stale Approve buttons come off (#1219)

A `#web-pm` item's **Approve** comes off once it is stale, as #932 does for a Request Summary: Slack's `chat.update` edits the item to the same words without its buttons, plus one line. It covers every item with Approve (`pr-waiting` with `approveSha`): a pull request on their list, a Slack request's change put to them and an undo. Rules in `.github/agents/slack-pm-buttons.ts`, tests in `tests/site-agents-slack-web-pm-stale-buttons.spec.ts`.

- **"Approved by <first name>, <time>"**: once their press is recorded, `approvePull()` in `slack-pm-receive.ts` edits the pressed item (`approvedOff()`).
- **"Replaced by a newer version"**: straight after a newer head of the same pull request is posted as a new item (`slack-pm-post.ts MODE=pr` and `pr-check-apply.ts`), the older heads' items lose theirs (`replaceOlder()`).
- **"Merged" or "Closed"**: `slack-due.ts` reads `#web-pm`'s recent messages on every dispatcher run and takes the button off each item whose pull request merged or closed (`sweepWebPmButtons()`), and any older head missed above. The dispatcher runs straight after every merge, so "Merged" follows at once; a close without a merge is caught on the next dispatcher run.

The button's own check is unchanged: a press on a head that moved still never counts. A failed `chat.update`, or an unreadable history, logs a notice and never fails the job.
