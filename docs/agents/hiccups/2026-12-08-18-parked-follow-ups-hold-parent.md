---
date: 2026-12-08
ticket: 18
cost: #19 sat unstarted after #18's last part merged, until the local window noticed, about 10 minutes
followUp: "#948"
---

## What happened

Every part of #18 (#920 to #924) merged, but #18 stayed open: the after-merge job had opened 15 follow-ups (#927 to #947) as sub-issues of #18, each `parked`, and a split parent closes only with its last open child. #19 is blocked by #18, so the dispatcher never started it.

## Workaround

The local window took #18 off #19's blockers, with a comment on #19 saying why, and turned `ready-for-agent` off and on to start it. #948 asks a Decider how parked follow-ups should count.
