---
date: 2026-12-10
ticket: 1237
cost: the first Slack message after #1229 was lost (no issue opened), and a live test to find it
followUp: #1237
---

## What happened

The first Slack message after #1229 (#1164) merged, at 09:12 UTC on 10 Dec 2026, opened no issue: run 48512153963 failed at "Refuse a replay (#1164)" with `GET /git/ref/heads/slack-seen: 404`. The step had made the `slack-seen` branch (its commit "Start the slack-seen branch (#1164)" is dated 09:12:59 and the branch read back later), then read it straight back and GitHub hadn't caught up with its own write. The code also swallowed any 422 on the create without logging its body, so the run didn't say what had happened (the ticket's body and the Project Manager's comment of 10 Dec 2026, 09:29).

## Workaround

None needed after the first message: the branch existed, and the next message (09:22, run 48514023385) passed. #1237 uses a branch it made at once, reads back only after a 422, and logs every refused call's body.
