---
date: 2026-12-12
ticket: 1293
cost: One fix round: Build and test went red on pull request #1365 although every touched spec passed in the build run
followUp: Fixed in this ticket's pull request (the spec loads those two scripts after setting both variables)
---

## What happened

`tests/site-agents-agent-undo.spec.ts` imported `agent-undo-run.ts` and `slack-pm-receive.ts` at its top. Both import `.github/agents/github.ts`, which throws at load when `GITHUB_REPOSITORY` or `GITHUB_TOKEN` is unset (`github.ts:12`). CI's test job sets neither, so the whole spec file failed to load in shard 1 ("Error: GITHUB_REPOSITORY and GITHUB_TOKEN are required … at ../.github/agents/github.ts:12", quoted in the fix round's context file). Unverified: why the build run's own test run of the same spec passed (182 passed); the model's shell may have had both variables set, so a spec that loads `github.ts` at import passes there and fails only in CI.

## Fixed

The spec now loads those two scripts with `await import()` inside the tests, after setting both variables with `??=`, as `tests/site-agents-redact.spec.ts` and `tests/site-agents-audience-tidy.spec.ts` already do. A spec that imports a script reaching `github.ts` should do the same.
