---
date: 2026-12-04
ticket: 306
cost: one deliberate API call on a real issue, and every re-run of a follow-ups step whose blocker listing failed would have failed until the listing worked again
followUp: "#306"
---

## What happened

`addBlockers` in `.github/agents/follow-ups-github.ts` adds every blocker blind when listing a follow-up ticket's blockers fails, and it was unverified what GitHub answers to a duplicate link (raised by #299's `Agent review`). On 4 Dec 2026 at 18:49 UTC `chesamel-bot` re-posted #175's existing blocker #170 (`POST /issues/175/dependencies/blocked_by`, `issue_id` 6745630113). GitHub answered `HTTP/2.0 422` with the body `{"message":"An error occurred while adding the blocking issue to the issue. Validation failed: Target issue has already been taken","status":"422"}`, and #175 still listed `[170]` afterwards, once. So a duplicate is refused, not accepted silently, and before #306 a re-run failed for as long as the listing kept failing.

## Workaround

#306: `alreadyBlocks()` counts only a 422 whose message contains `already been taken` as "already linked"; `addBlockers` logs `::notice::#<b> already blocks #<n>` and carries on with the other blockers. Any other error still fails the run.
