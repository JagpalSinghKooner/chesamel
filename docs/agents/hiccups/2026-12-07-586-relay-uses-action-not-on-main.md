---
date: 2026-12-07
ticket: 586
cost: one approved pull request stuck until the window re-ran its check
followUp: none
---

## What happened

PR #674 (#586) added the `gh-api-limit` action and changed `policy.yml`'s approval relay to use it by its path on `main` (`JagpalSinghKooner/chesamel/.github/actions/gh-api-limit@main`). The relay for #674's own approval runs the pull request's copy of the workflow, which looked for the action on `main` before it existed: `Can't find 'action.yml' … for action '…/gh-api-limit@main'`. So the approval landed but the `Policy check` never re-ran, and #674 sat approved and `BLOCKED`.

## Workaround

The local window started `policy.yml` on `main` by `workflow_dispatch` with `pr=674` (main's copy didn't use the action yet); #674 merged at 23:55 UTC. Any pull request that adds an action and switches a relay to it on `main` in the same change needs that one manual re-run.
