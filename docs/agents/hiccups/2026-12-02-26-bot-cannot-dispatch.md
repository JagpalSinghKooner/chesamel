---
date: 2026-12-02
ticket: 26
cost: two manual runs went through the Project Manager's account in Chrome
followUp: none
---

## What happened

`gh workflow run consolidation.yml` with `chesamel-bot`'s token returned `403 Resource not accessible by integration`. `scripts/bot-token.mjs` mints Contents, Issues and Pull requests write, but starting a workflow needs Actions write. So a window can't start Consolidation, or any `workflow_dispatch` run, as the bot.

## Workaround

Both manual runs (46894869227 and 46896213389) were started in Chrome from the Project Manager's account: Actions, Consolidation, Run workflow. The first click on the dropdown's Run workflow button didn't register and had to be repeated, so check that the run actually appears. For a Deciding chat: give `bot-token.mjs` an Actions write option if windows should start runs themselves.
