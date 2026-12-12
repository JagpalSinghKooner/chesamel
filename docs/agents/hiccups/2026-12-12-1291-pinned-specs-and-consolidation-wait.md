---
date: 2026-12-12
ticket: 1291
cost: about 15 minutes, and seven existing specs changed
followUp: none
---

## What happened

Seven existing specs failed on the first run, each pinning a string or list this ticket had to change: the 49 App-token jobs, the Coordinator's mode list and concurrency group (twice), the Designer's group and `options: [build]`, `WAITING_WORKFLOWS['role-coordinator.yml']`, Consolidation's work job `if:` and "consolidation.yml never contains `usage-limit`". Two of them (`site-agents-coordinator.spec.ts`, `site-agents-designer.spec.ts`) also forbade Checks write on any job but one, which a canary job needs to post `Canary (<role>)`.

The ticket's "no new write permission" also meant Consolidation's canary can't wait for the Claude usage limit: the job that starts `usage-limit-wait.yml` needs `actions: write`, which `consolidation.yml` doesn't grant, and the push job refuses a workflow that grants itself one (#651, #1187).

## Workaround

Each pinned spec now checks the new value, and the two write guards allow exactly one more job, `canary`, whose App token holds Checks write and nothing else. Consolidation's canary records the usage limit as a failure (`canaryWaits()` in `canary-rules.ts`), which the canary hold turns into a breaker issue, as a canary with no result would after 30 minutes anyway.
