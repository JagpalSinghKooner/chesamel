---
date: 2026-12-06
ticket: 407
cost: a build and two measuring runs on four pages, about 10 minutes
followUp: none
---

## What happened

#407 was opened from #384's pull request (#406) to make an open role's side column opening wrap to live's 9 lines on phones (ours 8). #385's pull request (#409, 1f55b0c) had already done it by cutting the opening to live's first 55 words, and it merged after #406 listed the follow-up, so the ticket started with nothing left to build. `measure.mjs` on all four roles, live and `--ours`, at 390px and 1440px showed every opening as tall as live's, within 1px.

## Workaround

The pull request adds a test pinning every role's line count at both widths (#385's test covered only Account Director) and changes nothing else, so the ticket still closes through a merge.
