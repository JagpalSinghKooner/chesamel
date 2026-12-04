---
date: 2026-12-04
ticket: 333
cost: one extra Chrome round on PR #346
followUp: none
---

## What happened

Approving PR #346 in Chrome, clicking the "Approve" radio in GitHub's "Finish your review" dialog by its accessibility reference (Claude in Chrome's `find`, then a click on the ref) left "Comment" selected, and "Submit review" stayed disabled with an empty comment, so nothing was submitted. `gh pr view 346 --json reviews` showed no approval afterwards.

## Workaround

Take a screenshot, click the radio by its position, zoom to check "Approve" is selected, then click "Submit review" by position, and confirm with `gh pr view <n> --json reviews` that a `JagpalSinghKooner APPROVED` review sits on the head commit. That worked first time on #346 and #347.
