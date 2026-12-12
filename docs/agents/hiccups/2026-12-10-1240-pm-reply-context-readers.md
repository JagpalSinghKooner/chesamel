---
date: 2026-12-10
ticket: 1240
cost: a search across every context reader before the change could land
followUp: Fixed in this pull request (isTrustedComment() in .github/agents/engine.ts)
---

## What happened

The ticket moves the Project Manager's `#web-pm` reply on a ticket from `chesamel-bot` to `chesamel-records`, but says nothing about who reads it. Every context file (`context.ts`, `context-rules.ts` for the parent, and the Coordinator's, Designer's, Reviewer's, `pr-check` and `refresh` contexts) kept only the Project Manager's and `chesamel-bot`'s comments (`isTrusted()`). Moved alone, the reply would have restarted the ticket while the restarted run never saw the answer.

## Workaround

Each of those readers now keeps a comment by `isTrustedComment()`: the two trusted logins, or `chesamel-records`' comment whose first line is the reply's marker, and no other `chesamel-records` comment. A test in `tests/site-agents-slack-pm.spec.ts` checks every reader uses it.
