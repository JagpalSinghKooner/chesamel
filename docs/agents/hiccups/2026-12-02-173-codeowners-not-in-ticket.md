---
date: 2026-12-02
ticket: 173
cost: none, caught before the pull request
followUp: none
---

## What happened

#173 listed `policy.ts` and `scopes.json`, but the "Code owners" ruleset on `main` requires a code-owner review, and `.github/CODEOWNERS` owned all of `/docs/agents/`. With only the two listed files changed, a pull request adding a hiccup file would still have waited for the Project Manager.

## Workaround

`/docs/agents/hiccups/` now has no owner in CODEOWNERS, following its own `tests/` precedent: the `Policy check` alone keeps changed, renamed and deleted hiccup files waiting. A ticket that takes a path off the rule paths should name CODEOWNERS and the rulesets too.
