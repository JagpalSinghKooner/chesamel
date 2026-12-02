---
date: 2026-12-02
ticket: 82
cost: about 5 minutes with #90 ready and unblocked but not started
followUp: a Deciding chat may want the forwarder to wake the dispatcher when a blocker is closed by hand
---

## What happened

#90's last blocker, #26, was closed by hand at 13:55 UTC after its pull request had already merged. The dispatcher only fills slots on a `repository_dispatch` (a `ready-for-agent` label, a merge, the Project Manager's comment, a manual run), and closing an issue isn't one. So #90 sat `ready-for-agent` with no open blocker and free slots, and no run started.

## Workaround

Taking `ready-for-agent` off #90 and adding it back woke the forwarder, and [SEO Specialist: build #90](https://github.com/JagpalSinghKooner/chesamel/actions/runs/46897051372) started at once. After closing a blocker by hand, re-add `ready-for-agent` on each ticket it unblocks, or run the dispatcher by hand.
