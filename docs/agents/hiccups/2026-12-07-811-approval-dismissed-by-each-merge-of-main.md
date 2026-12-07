---
date: 2026-12-07
ticket: 791
cost: two extra review-and-approve rounds, about 40 minutes
followUp: none
---

## What happened

#811 (a workflow change waiting for the Project Manager's approval) had to merge `main` twice, after #810 and then #808 merged into the same files. Each merge made a new head, GitHub dismissed the approval, and the pull request waited for a fresh `Agent review` and a fresh approval each time. Harness pull requests that touch the same workflow files and land close together keep knocking each other back.

## Workaround

The local window approved again after each new review. Landing pull requests that share files one at a time avoids it.
