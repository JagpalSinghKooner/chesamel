---
date: 2026-12-04
ticket: 310
cost: three pull requests left with auto-merge on while labelled needs-human
followUp: "#321"
---

## What happened

The first real run of `status.yml`'s `auto-merge-off` job (#286) failed. `needs-human` went on #305 at 21:19 UTC on 3 Dec, and run 47205435687 ended red with `Error: Resource not accessible by integration` from the `disablePullRequestAutoMerge` mutation, run with the job's github.token (`contents: read`, `pull-requests: write`). #304, #305 and #320 kept auto-merge on while labelled `needs-human`. Unverified: that the mutation also needs Contents write.

## Workaround

None needed yet: the red `Agent review` on all three stops a merge. #321 tracks the fix.
