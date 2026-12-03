---
date: 2026-12-03
ticket: 287
cost: one CI re-run on #301
followUp: none
---

## What happened

On #301 (head `97b8e2b`, a change to `production-check.yml` and its spec only), `Test shard 2 of 3` failed on its first attempt in `tests/our-work.spec.ts:146` ("Case Study slider › steps through the Case Studies with its buttons and counter": `expect(locator).toHaveText(expected) failed`, run 47197401907 attempt 1). Nothing in #301 touches the site.

## Workaround

None needed: the review workflow re-runs a red first CI attempt once. If the slider test fails again on an unrelated pull request, it is flaky and needs its own ticket.
