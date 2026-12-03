---
date: 2026-12-03
ticket: 285
cost: none, caught on the confirm dialog
followUp: none
---

## What happened

#303 changes `consolidation.yml`, which runs on a schedule. While #265 (a schedule stops when a GitHub App last changed it) was unproven, the Project Manager chose to have #303 merged from their own account in Chrome. GitHub's "Squash and merge" dialog said "This commit will be authored by" `chesamel-bot[bot]`'s address: a squash commit takes the pull request author's identity, not the person merging.

## Workaround

Cancelled, and used "Create a merge commit" instead, which the dialog showed authored by the Project Manager (merge commit `53c47e2`, merged by `JagpalSinghKooner`), as #293 was. To merge a schedule-carrying workflow as a person, use a merge commit.
