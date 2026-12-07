---
date: 2026-12-07
ticket: 792
cost: a few minutes moving a job the ready-made diff put in ci.yml into its own workflow
followUp: none
---

## What happened

The local window posted #792 as a three-part diff in ticket comments, made against `main` at b656f30. By the time the Harness Developer ran, #790, #791 and #794 had merged. `git apply --reject .site-agent/context.md` applied most of it straight from the context file, because git skips the Markdown around the diffs. Four hunks were rejected and were redone by hand: ci.yml's `fetch-depth: 2`, which #790 had already added; AGENTS.md's App-token count, now 33 to 34 because #794 added `review.yml:flaky`; a handoff.md paragraph #790 had extended; and the api-budget spec's list.

The diff's `main-red` job minted chesamel-bot's token inside `ci.yml`. #791's `tests/site-agents-preview-retry.spec.ts` asserts that `ci.yml` holds no `secrets.` at all, because ci.yml runs a pull request's own code. The window's tests had passed because they predated #791.

## Workaround

Moved the job, unchanged in what it does, into a new `.github/workflows/main-red.yml`, triggered by `workflow_run` after `CI` completes on `main`. That runs main's code only and needs no Actions policy. Then ran `npm run check` and every spec that reads a workflow file or one of the changed files (637 passed, 5 skipped).
