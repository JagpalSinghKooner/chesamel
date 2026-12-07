---
date: 2026-12-07
ticket: 863
cost: the pinned wrangler version in worker-deploy.yml couldn't be checked before merge
followUp: none
---

## What happened

#863 settles "a pinned `npx wrangler@<version> deploy`", leaving the version to the build. The Harness Developer's run can't read npm's registry: `npm view wrangler version` was refused ("This command requires approval"), and wrangler isn't in the repo's dependencies, so no lockfile names one. The run pinned `wrangler@4.20.0` from memory, unchecked. Nothing tests the deploy before it merges, since `worker-deploy.yml` runs only on a push to `main`.

## Workaround

If the first deploy fails because that version doesn't exist (`npm error notarget`), change the pin in `.github/workflows/worker-deploy.yml` (both lines; `tests/site-agents-slack-relay.spec.ts` checks they match) to one `npm view wrangler version` prints.
