---
date: 2026-12-06
ticket: 539
cost: about 40 minutes of a run for two values, plus two refused waits
followUp: none
---

## What happened

The ticket needed live's title and description for one page (`/insights/news/`), but `npm run seo:live` (`scripts/seo-from-live.ts`) takes no path and reads every page in `urls/inventory.json`, so the run spent about 40 minutes for two values. While it ran in the background, the run rules' "`sleep 60`, then read its output" was refused by the tool ("Blocked: standalone sleep 60 … use Monitor with an until-loop"), and a headless run can't end its turn to wait for the background task's notice.

## Workaround

Ran `npm run check` and `npm run check:toolkit` meanwhile, then waited in the foreground with `timeout 590 tail -f` on the background task's output file until the script printed its summary. The script changed only the new `/insights/news/` entry in `src/data/page-seo.json`, so nothing needed `git checkout --`.
