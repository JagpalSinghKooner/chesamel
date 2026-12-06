---
date: 2026-12-06
ticket: 630
cost: about 10 minutes waiting on a Policy check that couldn't pass
followUp: none
---

## What happened

Approving PR #643 in Chrome, the local window clicked the review dialog's "Approve" radio by its accessibility reference, then "Submit review" straight after. The radio never selected and the submit button stayed disabled, so no review was posted, but nothing on the page said so. The window then waited about 10 minutes for the `Policy check` to turn green; `reviewDecision` stayed empty. `GET /repos/.../pulls/643/reviews` showed only `chesamel-bot`'s comment.

## Workaround

Click the radio by its screen position, take a zoomed screenshot to see it selected, then submit, and confirm the page's URL ends in `#pullrequestreview-<id>` (or read the reviews list) before waiting on the `Policy check`.
