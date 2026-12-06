---
date: 2026-12-05
ticket: 435
cost: about an hour with every Policy check red ("could not run"), #448 and #449 held unmerged
followUp: "#435"
---

## What happened

From about 22:30 UTC on 5 Dec every `Policy check` failed with "API rate limit exceeded for installation" (reported by chesamel-cd, 22:49 UTC). chesamel-bot then had 4,701 calls left, so this was the Actions job token's own limit (1,000 an hour per repository), which `.github/policy/run.ts` uses for everything but posting the check. The same limit dropped six forwards earlier that evening (`2026-12-05-0-restarts-dropped-forwarder-rate-limit.md`).

## Workaround

None that night: re-run the Policy checks after the hourly reset. #449 makes `github.ts` and `hold-run.ts` wait for the reset; `run.ts` gets the same wait in a follow-on pull request once #451 (#371's retry helper) is on `main`, so a refused Policy check waits instead of going red.
