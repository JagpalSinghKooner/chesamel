---
date: 2026-12-05
ticket: 384
cost: one extra build and test round, about five minutes
followUp: none
---

## What happened

Ticket 384 asks for the Apply button 59px under "/ get started now"'s top at 1440px. The first build raised the ButtonRow's own top margin, and `tests/open-role-side-column.spec.ts` (#358) failed: it checks that the element after each side-column heading starts 16px under it, at 1440px too. Changing that existing test would make the pull request wait for the Project Manager. Live has both: its heading keeps a 16px bottom margin (`measure.mjs /careers/account-director/` printed `mb 16px`) and its button still sits lower.

Also, as in #381's hiccup, the screenshot server on port 4321 stopped `npx playwright test` from starting its own server until it was stopped, and two of my shell commands (one with a `$?`, one with a `for` loop over a variable) were refused as "can't be checked before it runs", so each step ran as its own plain command.

## Workaround

Kept the row's `mt-4` and padded the button down inside the row (`pt-role-apply`), so both the old test and the ticket hold.
