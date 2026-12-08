---
date: 2026-12-08
ticket: 1029
cost: the test reproduces #1003's body from the ticket's description, not from the body itself, so its exact Also: wording is unverified
followUp: "#1029"
---

## What happened

The ticket's Settled decisions ask for a test that reproduces the bug "from #1003's real body". A Harness Developer run may read only its context file (no `gh pr view`, ADR-0009 decision 5), and the context file quotes the ticket, not #1003's body; `git log -E --grep="#(1003|997|989)"` printed the squash commits, which carry the pull requests' titles and commit lines but not their bodies. So the run couldn't see the exact `Also:` wording on #1003, #997 or #989.

It didn't block the fix: `grep` for `Also:` in `.github/agents` printed no match on `main`, and `after-merge.ts` closed only `ticketOf()`'s one ticket, so no wording of an `Also:` line could have closed #965. Unverified: how #947 (#997) and #929 (#989) did close, since nothing on `main` read their `Also:` lines either; most likely by hand or from a local window.

## Workaround

The test (`tests/site-agents-also-tickets.spec.ts`) uses the body shape the ticket describes (`Ticket: #964`, then `Also: #965`) and every other wording such a line plausibly takes (several numbers, bold, `Also tickets:`, lower case, a title after the number). A context file that quoted the merged pull request's body for a ticket that names one would let the next run test the real text.
