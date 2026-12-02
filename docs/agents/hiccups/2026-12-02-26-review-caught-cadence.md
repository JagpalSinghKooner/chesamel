---
date: 2026-12-02
ticket: 26
cost: two fix rounds on #168 (two maintainer pushes and Keychain prompts)
followUp: "#186"
---

## What happened

Agent review caught two flaws in #168 that the window's own tests missed:

1. **The weekly cadence would have broken.** The due check read only the 40 newest runs of `consolidation.yml`. But every issue comment in the repo, and every Diary relay run, also starts that workflow, with its jobs skipped. Within a week the real last run would drop off the page, and Consolidation would then run every day.
2. **A `Drop` could be lost.** The concurrency group was set for the whole workflow. GitHub keeps one pending run per group, so a later comment, even the bot's own reply, could replace a queued `Drop L4` run, and that Lesson would silently stay in. An approval landing while a drop was queued could merge it with the Lesson still in.

Its last note (a flagged item's text isn't escaped like a Lesson's) was left to #186.

## Workaround

Fixed in #168 before merge: the last run is looked up by event (schedule or manual), concurrency is set per job, and every run applies all of the Project Manager's `Drop` comments. An approval with a drop still unapplied applies it first and asks for a fresh approval. The `diaries` commit is also pinned, so the model and the pull request read the same entries. Lesson for windows: a workflow with `issue_comment` or `workflow_run` triggers gets a run for every such event, so never count on "the latest runs" being the meaningful ones.
