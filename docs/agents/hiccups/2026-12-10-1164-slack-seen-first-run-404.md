---
date: 2026-12-10
ticket: 1164
cost: Slack refused every message from #1229's merge until 09:22 UTC; a local fix attempt and a test request
followUp: "#1237"
---

## What happened

#1229 made the `slack` job refuse a replay by reading `seen.json` on a `slack-seen` branch. On the first message after the merge the branch didn't exist yet, the read answered 404, and the job stopped, so Slack was down. Creating the branch by hand then answered "Reference already exists": GitHub had created it, but the next read hadn't seen it yet (a read-after-create lag, once only). From 09:22 UTC Slack worked again.

## Workaround

None needed after the first run. #1237 makes the first run create and re-read the branch so it never fails. The lesson: a change to the Slack path is tested with a real Slack message right after it merges, not only unit tests.
