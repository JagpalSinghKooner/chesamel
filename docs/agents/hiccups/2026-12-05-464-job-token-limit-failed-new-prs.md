---
date: 2026-12-05
ticket: 464
cost: the first CI run of PRs #468 and #469 failed; Agent review waits for a re-run
followUp: "#435"
---

## What happened

At 22:48 UTC, two minutes after chesamel-bot's own allowance reset, the `Policy check` (`.github/policy/run.ts`) and `URL parity on Preview` ("Wait for the Cloudflare Preview") failed on both new pull requests with `API rate limit exceeded for installation`. That is the Actions job token's limit (1,000 requests an hour per repository), not chesamel-bot's: the bot had about 4,900 calls left. A local window can't re-run them, because neither chesamel-bot nor the reader token holds Actions write.

## Workaround

Waited for the review sweep's one re-run of a red first attempt. The job token's limit is #435 decision 5; splitting chesamel-bot's budget (ADR-0012) doesn't touch it.
