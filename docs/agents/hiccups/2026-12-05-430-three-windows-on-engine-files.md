---
date: 2026-12-05
ticket: 430
cost: three rounds of window messages before branching; a merge-main-in queued for two windows
followUp: none
---

## What happened

#430 (`.github/policy/run.ts`, one new job in `.github/workflows/review.yml`), #433 (a step in every App-token job, `review.yml` included) and #371 (`run.ts`) all needed engine or policy files on the same evening, though `handoff.md` allows one open pull request per engine file. Nothing on GitHub showed which window held which file; it took `ListAgents` and messages.

## Workaround

Agreed by message: #430 opens first, #371 waits for it to land and merges `main` in, #433 adds its API-budget steps to whichever lands second. #430 kept its `review.yml` change to one new job at the end so neither side edits the other's lines.
