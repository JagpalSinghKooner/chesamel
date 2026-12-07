---
date: 2026-12-07
ticket: 774
cost: one refused push and a merge of main, a few minutes
followUp: none
---

## What happened

The first `git push origin 774-off-white-dark-headings` was refused: "refusing to allow a GitHub App to create or update workflow `.github/workflows/ci.yml` without `workflows` permission". The branch's one commit touched no workflow (`git log --oneline origin/main..HEAD` listed only 182a4c3, a site change). While the run worked, `main` moved from 8bed692 to 37e7966 (#821), which changed `.github/workflows/ci.yml` (`git diff --stat 8bed692 origin/main`). The refusal seems to compare a new branch with `main`'s current tip, not with the branch's own parent, so a branch cut from the older `main` counted as changing `ci.yml` back.

## Workaround

`git fetch origin main`, then `git merge origin/main` (never a rebase), then the same push, which went through. A Developer run that starts just before a workflow change merges may hit this; merging `main` before the first push avoids it.
