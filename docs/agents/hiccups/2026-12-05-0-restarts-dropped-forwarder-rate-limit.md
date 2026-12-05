---
date: 2026-12-05
ticket: 0
cost: six restarts from the Project Manager's account lost silently; re-run by hand later
followUp: none
---

## What happened

At 21:47 to 21:49 UTC the Decider window posted restart comments from the Project Manager's account on #405, #399, #395, #389 and #336, and took `needs-human` off #365. All six `forwarder.yml` runs (47573210436, 47573233702, 47573254005, 47573271994, 47573293872, 47573320010) failed in `forward.ts` at `POST /dispatches`: 403 "API rate limit exceeded for installation". That is the forwarder's own `GITHUB_TOKEN`; `chesamel-bot` had 4,641 of 5,000 calls left then. Nothing told the Project Manager: the tickets kept `needs-info` and no comment was posted.

## Workaround

Waited and re-ran the failed forwarder runs (a re-run keeps `github.actor` and the event's sender, so it still counts as the Project Manager). Waiting for the bot's limit (reset 21:45) was not enough: the job token has its own limit.
