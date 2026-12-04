---
date: 2026-12-04
ticket: 383
cost: a register row left "Status unclear" with an Unverified source, and a few retries of refused edit commands
followUp: none
---

## What happened

#383 settled one part of register row 150 (the open role's side column headings), which #358 wrote for several differences. The row needs an open ticket or a follow-up item for what is left (the opening's line count, the Apply button's gap, the description's paragraph and list spacing), but a Developer run can't read PR #380's `## Follow-ups` or list #358's other follow-up tickets (`gh issue view` and `gh api` are refused, and the squash commit's message holds only its title). The same gap as `2026-12-04-368-sibling-follow-ups-unseen.md`.

Also: `python3 -` with a heredoc, `sed -i` and a `for` loop over `compare.py` were each refused ("requires approval" / "a variable in this command can't be checked"), so edits went through the edit tool and the four comparisons were run one by one.

## Workaround

The row keeps #358 for what is left, marked "Unverified" for where its tickets came from, and the pull request opens no new follow-up items, to avoid duplicates. A context file that listed a ticket's sibling follow-ups (the parent's open sub-issues) would settle it.
