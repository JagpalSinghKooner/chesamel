---
date: 2026-12-08
ticket: 981
cost: two local test runs, a few minutes
followUp: none
---

## What happened

A test checking that #792's test selection picks the new spec looked for `tests/site-agents-checkout-imports.spec.ts` in `selectTests()`'s `specs` and failed, though its `reasons` named that path: `specs` holds paths relative to `tests/` (its doc comment in `.github/agents/test-selection.ts` says so), while `reasons` and every other path in the rule are repository paths. A new spec file also has to be staged before `git ls-files` lists it, so the same test failed until `git add`.

## Workaround

Looked for `site-agents-checkout-imports.spec.ts` in `specs`, with a comment saying why, and staged the spec before running it.
