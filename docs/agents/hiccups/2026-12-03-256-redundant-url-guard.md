---
date: 2026-12-03
ticket: 256
cost: a redundant condition left in two jobs of production-check.yml
followUp: none yet; listed as a follow-up in #256's result
---

## What happened

`tests/site-agents-production.spec.ts` ("a manual run with a url only reports") counts exactly two job `if:` lines containing `!inputs.url`. #256 makes the rollback and green jobs ask for `github.event_name == 'push'`, which already excludes every manual run, but the batch rules forbid changing an existing test, so dropping `!inputs.url` would have turned that test red.

## Workaround

Both jobs keep `!inputs.url` beside the new `github.event_name == 'push'` (always true on a push, so harmless), and the new `tests/site-agents-production-manual.spec.ts` asserts the push condition.
