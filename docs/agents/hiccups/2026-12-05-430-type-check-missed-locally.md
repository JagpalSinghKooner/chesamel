---
date: 2026-12-05
ticket: 430
cost: one red CI run (two attempts) and a red Agent review on PR #441
followUp: none
---

## What happened

`Test shard 1 of 3` failed on `astro check`: the new `tests/policy-check-agent-review.spec.ts` set `problem: null` on a `ScopeInput`, whose `problem` is `string | undefined`. Locally only the Playwright specs and an ad hoc `tsc` with my own flags had run; Playwright strips types, so it passed. The first attempt also hit chesamel-bot's API limit (`URL parity on Preview` and `Policy check` red at 21:32 UTC), which hid the real failure until the re-run.

## Workaround

Dropped `problem` from the fixtures and checked with `npx tsc --noEmit -p tsconfig.json` (the project's own config) before pushing again.
