---
date: 2026-12-05
ticket: 384
cost: one fix round, about ten minutes
followUp: none
---

## What happened

The `Agent review` of pull request 406 sent it back because the open-role register row in `docs/changes-from-live.md` still said its tickets open "from #358's follow-ups when #358 merges", and the pull request had no `## Follow-ups` items. It asked for `existing: #<n>` on each item #358's follow-ups had already opened. A Developer run can't read issues (`gh issue view` and `gh api` are refused, ADR-0009 decision 5), and its context file holds only its own ticket, so the run couldn't list which tickets pull request 380's follow-ups opened.

## Workaround

Found the open tickets from their branches instead: `git branch -r` printed `origin/383-sidebar-heading-live` (commit e7607a2, "Side column headings as live's…") and `origin/359-open-role-description-spacing` (commit d422234, "Open role's description: paragraphs 25px apart, list items 28px"), neither merged into `main`. The opening's wrap on phones had no branch, so it went in as a new `copy-live` item. If pull request 380 already opened a ticket for it, the after-merge workflow will open a duplicate.
