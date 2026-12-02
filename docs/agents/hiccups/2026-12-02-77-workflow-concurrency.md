---
date: 2026-12-02
ticket: 77
cost: one send-back from Agent review, a second maintainer push and a fresh approval
followUp: none
---

## What happened

`status.yml` first set its `concurrency` group for the whole workflow. GitHub applies a workflow-level group before the job's `if`, so an event the filter skips (a `check_run` other than `Cloudflare Pages`, an unrelated label) could replace a pending run that would have rewritten the body. Agent review caught it on #193. #168's review had caught the same trap in `consolidation.yml`.

## Workaround

Moved the group onto the job, as `dispatcher.yml` and `consolidation.yml` do, with a test. For a Deciding chat: any workflow with a filtering `if` puts its concurrency on the job, never the workflow; a shared rule test could enforce it.
