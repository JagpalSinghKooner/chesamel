---
date: 2026-12-02
ticket: 175
cost: none yet; a wrong guess would have shown only on the first red run
followUp: none; the first rollback rehearsal proves it
---

## What happened

#170 put `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_PAGES_PROJECT` in the `agents` environment, but its comment doesn't say whether as secrets or variables, and `chesamel-bot` can't list either (`gh api …/environments/agents/secrets` answered 403 "Resource not accessible by integration").

## Workaround

`production-check.yml` reads each as `secrets.X || vars.X`. `production-rollback.ts` names any missing value in the `production-red` issue instead of failing silently.
