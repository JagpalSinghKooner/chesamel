---
date: 2026-12-01
ticket: 149
cost: every local test run rebuilt the whole site; no check of motion.mjs on live /careers/
followUp: fixed in #153 (one allow rule per script; `motion.mjs` reads `--select` and `--shots` through `args.mjs`)
---

## What happened

The runner refused `node scripts/measure-live/motion.mjs /careers/` (with or without options), any command with an environment prefix such as `BASE_URL=… npx playwright test`, and writing a throwaway fixture outside the repo. So the new `motion.mjs` could not be tried on live, and each `npx playwright test` built the site first.

## Workaround

The new test file runs every script against a local fixture it writes itself, which covers each acceptance criterion; the live run is left to the Designer on #150.
