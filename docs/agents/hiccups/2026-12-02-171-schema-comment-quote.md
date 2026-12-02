---
date: 2026-12-02
ticket: 171
cost: one failed local test run
followUp: none
---

## What happened

A nested `$comment` added to `coordinator-output.schema.json` said "couldn't". Only the top-level `$comment` is stripped before the schema goes into `claude_args` in single quotes, so `tests/site-agents-coordinator.spec.ts` ("holds no single quote") failed.

## Workaround

Reworded the nested comment without an apostrophe. A nested `$comment` in either answer schema must hold no single quote.
