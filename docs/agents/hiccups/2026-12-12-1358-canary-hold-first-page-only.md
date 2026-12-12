---
date: 2026-12-12
ticket: 1358
cost: the whole queue held from about 10:13 UTC after #1348's merge, with both canaries green; the fix ticket itself couldn't start through the queue and was started by hand
followUp: "#1358"
---

## What happened

After #1348 merged (bb9f5bd), both canaries passed by 10:12 UTC and `canary-watch` sent `freed` at 10:13, yet every fill after that said "Held: … waits for `Canary (developer)` and `Canary (reviewer)`". `readCanaryState()` in `.github/agents/canary-hold.ts` reads one page of `/commits/<sha>/check-runs?filter=all&per_page=100` with no name filter. GitHub lists check runs newest first, and `main`'s head collects about 100 skipped jobs every minute or so (bb9f5bd had 535 by 10:23), so the canary results fell off page 1 within minutes. #1338's own merge only lifted because its fill read inside that window. The hold also stops the fill, so the ticket to fix it could not start by itself: a deadlock.

## Workaround

The Project Manager's local window opened #1358 and started `role-harness-developer.yml` on it by hand (`workflow_dispatch`, `in-progress` added), so its pull request still went through every check. Lesson: any check that reads a busy commit's check runs must ask by `check_name` (or page through all of them), and a gate that holds the queue needs a way to start its own fix.
