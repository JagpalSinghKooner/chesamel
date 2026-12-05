---
date: 2026-12-05
ticket: 348
cost: one pull request (#444) opened from the Project Manager's account, closed and reopened as #445
followUp: none
---

## What happened

A local window ran `export GH_TOKEN=$(node scripts/bot-token.mjs) && … gh pr create …`. The token mint printed `bot-token: fetch failed` and exited, but `export` still succeeded with an empty `GH_TOKEN`, so `gh` fell back to the Project Manager's own login and opened #444 as `JagpalSinghKooner`. The `Policy check` passes the Project Manager's own pull requests without an approval, so a rule-path change would have skipped its gate.

## Workaround

Closed #444 and opened #445 from the same branch as `chesamel-bot`. From then on the window checked the token before using it: `T=$(node scripts/bot-token.mjs) && [ ${#T} -gt 100 ] && export GH_TOKEN=$T`. `bot-token.mjs` could exit non-zero on a failed mint, and the snippet in `handoff.md` could guard against an empty token.
