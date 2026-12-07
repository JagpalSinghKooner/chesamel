---
date: 2026-12-07
ticket: 569
cost: two fix rounds and a needs-human stop on a red `Build and test` whose cause the fix runs couldn't see
followUp: none
---

## What happened

`tests/site-agents-api-limit-model-jobs.spec.ts` imported `MODEL_JOBS` and `WORK_JOB` from `.github/agents/usage-limit-github.ts`, which imports `./github.ts`. `github.ts` throws at load with no token (`.github/agents/github.ts` line 10: `throw new Error('GITHUB_REPOSITORY and GITHUB_TOKEN are required')`). CI's test job sets no `GITHUB_TOKEN`, and Playwright loads every spec file, so every shard failed before any test ran (the local window's diagnosis on #569, from CI run 47707720934). The fix runs' job does have a token, so the spec passed there and the red couldn't be reproduced; fix round 2 chased a different lead (`safe.bareRepository`, `docs/agents/hiccups/2026-12-06-569-red-check-no-failing-test.md`).

## Workaround

Moved `MODEL_JOBS` and `WORK_JOB` into the pure `.github/agents/usage-limit.ts` (whose only import is `engine.ts`, which imports nothing), and the spec now imports only from there. A run with `GITHUB_TOKEN` unset (`env -u GITHUB_TOKEN npx playwright test …`) was refused to the Harness Developer, so the check is by the import chain (`grep -n "^import"` on the spec, `usage-limit.ts` and `engine.ts`).

Lesson for any spec: import only pure rule files (`*-rules.ts`, `usage-limit.ts`), never a file that imports `github.ts`; run a script that does by path in a child process, as the spec already does.
