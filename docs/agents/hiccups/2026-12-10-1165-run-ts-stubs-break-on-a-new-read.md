---
date: 2026-12-10
ticket: 1165
cost: one failed local test run and an edit to an existing test
followUp: none
---

## What happened

Adding one GitHub read to the `Policy check` (`readPause()`, the open `paused` issues) failed `tests/site-agents-lesson-auto-merge.spec.ts`, whose stand-in GitHub answers 418 to any route it doesn't list, and changed the call count `tests/policy-check-calls.spec.ts` pins. Neither test is about pausing.

## Workaround

Added the one route to the Lesson spec's stand-in and raised the pinned count from 13 to 14 with a line saying which call it is. Any later read `run.ts` adds needs the same two edits.
