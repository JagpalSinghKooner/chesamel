---
date: 2026-12-06
ticket: 457
cost: two stopped runs and two restarts (about 35 minutes)
followUp: none
---

## What happened

The first run stopped because live answered `shots.mjs` and `text.mjs` with a bot check ("Please wait while your request is being verified..."), a passing blip. The second stopped with `needs-info` because `tests/news.spec.ts:184` pinned the old breadcrumb step ("News"), and the parent's Settled decisions say changing an existing test stops the run. The follow-up's question to the Project Manager asked only what to build, not about the test that would have to change.

## Workaround

The night shift restarted after the bot check passed, then allowed changing line 184 to the `Blog` link with the same href. This run built it. As #137's row in `docs/agents/hiccups.md` already suggests, a `decide` follow-up's question could `git grep tests/` for the text it changes before it is asked.
