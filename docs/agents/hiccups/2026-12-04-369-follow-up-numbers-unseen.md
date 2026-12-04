---
date: 2026-12-04
ticket: 369
cost: a send-back on pull request #397 and a fix run; the Follow-ups section had to be emptied, which stops the run with `needs-human` for the Project Manager to confirm
followUp: none
---

## What happened

Pull request #397's two Follow-ups items (the separators' stroke colour and the phone dropdown) repeated work that `docs/changes-from-live.md` on `main` already gives to "a follow-up ticket from #368" (the rows starting "The breadcrumb's slash is drawn in the steps' colour" and "On phones, live's breadcrumb row keeps 40px"). `Agent review` sent it back, asking for `existing: #<n>` naming #368's follow-up tickets, or None. A Developer run can't read those numbers: `gh issue view` and `gh api` are refused, the squash commit 9463f09's message holds only its title, and the register rows name no ticket number. The same gap as `docs/agents/hiccups/2026-12-04-368-sibling-follow-ups-unseen.md`.

## Workaround

Replaced the Follow-ups section with None rather than guess a ticket number. The Report job stops a run that drops an item with `needs-human`, so the Project Manager confirms the drop. A context file listing the parent's open sub-issues (or the register rows naming their follow-up tickets by number) would let a run write `existing: #<n>`.
