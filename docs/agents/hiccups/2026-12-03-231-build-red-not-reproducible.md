---
date: 2026-12-03
ticket: 231
cost: one fix round, about 15 minutes of local test runs
followUp: none
---

## What happened

Fix round 1 on pull request #304 started from a red `Build and test` on 229daef, but the context file names only the check and its run link, not the failing test, and a Developer run may not read the run's log (`gh api` and web fetches are refused). After `git merge origin/main`, `npm run check` (0 errors), `npm run check:toolkit` (no violations) and every spec outside `tests/url-parity/` passed locally, so the red couldn't be reproduced or pinned to a test.

## Workaround

Merged `main` in and pushed, so CI runs again on the new head. A fix-round context that quoted the failing tests from the run's summary would let the Developer fix the right thing instead of guessing.
