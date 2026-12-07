---
date: 2026-12-07
ticket: 830
cost: one wasted restart, about 8 minutes
followUp: none
---

## What happened

To restart #830 (see `2026-12-07-830-ghost-queued-runs.md`), the local window took `ready-for-agent` off and put it back, as the watch's restart is described. The dispatcher's fill logged "In flight: #869, #846, #830, #220 … Nothing to start": a ticket that still carries `in-progress` counts as in flight and isn't in the frontier, so the toggle started nothing. Taking `in-progress` off along with `ready-for-agent`, then adding `ready-for-agent` back, started `Coordinator: refresh #830` within a minute.

## Workaround

A by-hand restart of a stalled `in-progress` ticket takes `in-progress` off too. Whether the Coordinator watch's own 2-hour restart does the same is not checked here.
