---
date: 2026-12-03
ticket: 287
cost: one Keychain prompt and a question to the Project Manager
followUp: none
---

## What happened

`chesamel-bot` squash-merged #300 (`status.yml`) and #302 (`production-check.yml`) without trouble, but its squash merge of #301 (also `production-check.yml`, approved and green on `97b8e2b`) was refused: "refusing to allow a GitHub App to create or update workflow `.github/workflows/production-check.yml` without `workflows` permission (mergePullRequest)". #301 had branched before #302 changed the same file on `main`. Unverified: that this is the cause; the likely reading is that a merge whose resulting workflow file matches neither the branch nor `main` counts as the App writing it, while #300 and #302 were current with their file.

## Workaround

The Project Manager chose the maintainer token: `GH_TOKEN=$(node scripts/bot-token.mjs --maintainer) gh pr merge 301 --squash --match-head-commit <sha>` (one Keychain prompt), merged as `cba69b8`. When two pull requests in a batch change the same workflow file, expect the second one's merge to need the maintainer token, and ask at the start.
