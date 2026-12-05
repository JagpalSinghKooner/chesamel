---
date: 2026-12-05
ticket: 348
cost: about 20 minutes with every chesamel-bot call refused, across all windows and agents
followUp: none
---

## What happened

At 21:21 UTC chesamel-bot's GitHub App hit its 5,000 calls an hour (`API rate limit exceeded for installation ID 187281890`, reset 21:45:41 UTC, from `gh api rate_limit`). A local window ("Build rule fixes") was polling two pull requests' check runs every 10 seconds with the bot's token while several other windows and the harness used the same App, the second time that day (chesamel-78 reported one at 01:44 UTC that stalled agents for 8 hours).

## Workaround

Stopped polling with the bot's token, read pull request state in Chrome from the Project Manager's account, and waited for the reset. Local watchers should poll once a minute at most and stop as soon as their condition holds.
