---
date: 2026-12-09
ticket: 1033
cost: one refused push and a merge of main, a few minutes
followUp: none
---

## What happened

The first `git push origin 1033-network-paragraph-links` was refused with "refusing to allow a GitHub App to create or update workflow `.github/workflows/review.yml` without `workflows` permission", though the branch's two commits changed no workflow (`git diff --stat origin/main...HEAD` listed only site files). The run's checkout was at 0ae53aa, and `git fetch origin main` showed main had since moved to 827f8e7 (#1090, which changed `review.yml`). Unverified: GitHub seems to judge a new branch against main's head, so the branch looked as if it undid that workflow change.

## Workaround

`git merge origin/main` into the branch (no rebase, no force), then the same push went through.
