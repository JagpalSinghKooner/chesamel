---
date: 2026-12-10
ticket: 1225
cost: about an hour with nothing building; one needs-human on #1225
followUp: a ticket to retry GitHub 5xx answers in the dispatcher and the review's prompt step
---

## What happened

GitHub answered 503 ("No server is currently available") for about two minutes, 11:58 to 12:00 UTC. Two runs called it once and stopped: the `Agent review` on #1246 (step "Write the prompt file", reading #1225's comments), which added `needs-human` to #1225, and the dispatcher's "Fill free slots" at 11:59, reading the `paused` issues. Nothing retried them, so no ticket started until the review was re-run by hand at about 12:50.

## Workaround

Re-run the failed review (`gh run rerun <id> --failed`). The Policy check already retries a 5xx read (#371); `github.ts` in the dispatcher and the review's prompt step don't, and should.
