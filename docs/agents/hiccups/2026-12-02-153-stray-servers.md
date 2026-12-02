---
date: 2026-12-02
ticket: 153
cost: three failed local test runs and about 10 minutes
followUp: none; the Project Manager may want to stop the two leftover servers
---

## What happened

Local `npx playwright test` couldn't start its server: port 4321 was held by another window's `serve-dist.ts` (worktree `145-repro`), and port 4399 by an `astro preview` another session started six days earlier and left running. The config never reuses a server on its port (rightly), so the run timed out waiting.

## Workaround

Ran with `PORT=4477` (free), which `playwright.config.ts` supports. Neither leftover server was stopped, since both belong to other sessions.
