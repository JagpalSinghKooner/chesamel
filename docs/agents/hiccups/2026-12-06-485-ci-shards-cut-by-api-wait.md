---
date: 2026-12-06
ticket: 485
cost: about 20 minutes of CI and a re-run
followUp: none
---

## What happened

PR #568's first CI run (47618363460, head 0f5a088): each `Test shard` ran `docs-only-check.ts`, whose `GET …/pulls/568/files` was refused for GitHub's API limit on the job token (403). The #435 client waited "1223 seconds for the reset", and the shard's 15-minute `timeout-minutes` cancelled all three shards at 06:47 UTC, so `Build and test` went red. This is the case the Project Manager kept on purpose in #485 (CI's caps stay 15 and 25): a long API wait in CI ends red and is restarted.

## Workaround

chesamel-da re-ran the failed jobs from the Project Manager's login after the reset.
