---
date: 2026-12-09
ticket: 1048
cost: one fix round on a red `Build and test` that the build run's own tests couldn't show
followUp: none
---

## What happened

`tests/site-agents-lesson-auto-merge.spec.ts` imported `lessonAutoMerge` and `lessonMergeComment` from `.github/agents/lesson-auto-merge.ts`, which also imported `./github.ts` for `turnOnLessonAutoMerge()`. `github.ts` throws at load with no token (line 10: `throw new Error('GITHUB_REPOSITORY and GITHUB_TOKEN are required')`), and CI's test job sets none, so `Test shard 1 of 3` failed on a9108b0 with that error before any test ran (the log quoted in this fix round's context file, CI run 48290542021). The build run's job has a token, so the same specs passed there (`167 passed`). It is the same trap as `docs/agents/hiccups/2026-12-07-569-spec-import-loads-github-ts.md`.

## Workaround

Split the pure functions into `.github/agents/lesson-auto-merge-rules.ts` (imports only `consolidation-rules.ts` and `engine.ts`), kept `turnOnLessonAutoMerge()` in `lesson-auto-merge.ts`, and pointed the spec at the rules file. A new test in the spec imports the rules file in a child process whose environment holds only `PATH`, so a spec that loads `github.ts` again fails locally too, token or not.
