---
date: 2026-12-04
ticket: 368
cost: a register row left "Status unclear", and a guess at which differences other tickets already cover
followUp: none
---

## What happened

#368 settled one part of a register row that #357 wrote for three differences (spacing, colours, the rule under the strip). The row needs an open ticket or a follow-up item for what is left, but a Developer run can't read PR #363's `## Follow-ups` or list #357's other follow-up tickets (`gh issue view` and `gh api` are refused, and the squash commit's message holds only its title), so it can't name them with `existing: #n` and can't tell whether a new item would open a duplicate.

Also: the ticket said "an 8px slash", which read as a text "/"; live's slash is an 8 by 16 inline SVG (found with a Playwright probe of live), so the first build used text and measured 7px.

## Workaround

The row keeps #357 for the colours and the rule, marked "Unverified" for where their tickets came from, and only the differences found on #368 (the slash's colour, the phone dropdown and wrap) got new follow-up items. A context file that listed a ticket's sibling follow-ups (the parent's open sub-issues) would settle it.
