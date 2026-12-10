---
date: 2026-12-10
ticket: 1248
cost: one fix round (CI's Build and test red on 69c4e0a)
followUp: none
---

## What happened

`isTrustedTicket()` in `engine.ts` imported `trustedUndoOf()` from `../policy/slack-undo.ts`. Many workflow jobs check out `.github/agents` alone and import `engine.ts` (the forwarder, the dispatcher's after-merge, main-red, production-check and others), so their scripts could no longer load. `tests/site-agents-checkout-imports.spec.ts` caught it in CI (10 failing workflow tests), but the specs run before pushing didn't include it, because none of them named `engine.ts`'s import.

## Workaround

The marker file now has a byte-for-byte copy in the agents folder, `.github/agents/slack-undo-mark.ts`, as `slack-approved.ts` has (#978, #981). Every `.github/agents` file imports the copy, and `tests/site-agents-slack-undo.spec.ts` checks the two stay equal. When an agents file gains an import, run `tests/site-agents-checkout-imports.spec.ts` too.
