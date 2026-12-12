---
date: 2026-12-10
ticket: 1240
cost: a red Build and test and a fix run
followUp: Fixed in this pull request (tests/site-agents-coordinator-watch.spec.ts)
---

## What happened

The build ran every spec that imported or read a file it changed, but `tests/site-agents-coordinator-watch.spec.ts` reaches `dispatch-sender.ts` only by running `.github/agents/dispatch.ts` on a fake GitHub, so it wasn't on that list. Its two pause-switch tests sent a `resume` from `chesamel-bot` with the message `resumed`, which #1240 now refuses (no `paused` issue named, no `chesamel-records` record), and CI's shard 1 went red on both.

## Workaround

The fixture now sends `webPmResumeMessage([7])` and its fake GitHub answers for #7: closed, with `chesamel-records`' resume record newer than its creation. A second issue, #8, is the one that still pauses. When a change touches the dispatcher's rules, also grep `tests/` for specs that run `dispatch.ts` itself.
