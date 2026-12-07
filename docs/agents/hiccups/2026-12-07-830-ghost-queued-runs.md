---
date: 2026-12-07
ticket: 830
cost: #830 held a Site slot for about two hours with nothing running
followUp: none
---

## What happened

Between 19:11 and 19:19 UTC GitHub Actions created 18 runs that never got a job and stayed `queued`: 7 Coordinator dispatches, 4 Status issue, 3 forwarder, 2 Agent review, 1 Diary and 1 Production hold. Two more Coordinator dispatches ended `startup_failure`. Runs created after 19:19 ran normally. One of the queued Coordinator runs was #830's `refresh` (it was `stale`), so #830 carried `in-progress` from 19:12 with no run and no pull request. The other lost runs were harmless: the sweep covers Agent review, later Status issue runs overtook theirs, and the forwarder, Diary and Production hold events were for #815 (already merged) and #869 (built later). The local window found it at 21:00. Its attempt to cancel the 18 queued runs was refused by its own permission settings, so they are still there.

## Workaround

Find runs stuck `queued` with no jobs (`gh api "repos/<repo>/actions/runs?status=queued"` and each run's `/jobs`), and restart any ticket whose start was one of them: see `2026-12-07-830-restart-needs-in-progress-off.md`.
