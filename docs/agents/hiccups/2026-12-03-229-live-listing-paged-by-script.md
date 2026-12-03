---
date: 2026-12-03
ticket: 229
cost: about 15 minutes and one throwaway Playwright spec
followUp: none
---

## What happened

The Design Brief left live's Blog listing card for the post with no picture "Unverified": live pages its listing by script, so `measure.mjs /insights/blog/page/16/` and `text.mjs '/insights/blog/?fwp_paged=16'` both read page 1. The measuring scripts take no query string (`args.mjs`), and `text.mjs --click` clicks only the pager links on the page when it loads, so neither could reach page 17.

## Workaround

A throwaway spec under `tests/` (run with `npx playwright test`, deleted before committing) opened live's `/insights/blog/`, clicked the "next" pager link until the post's card showed (the 17th page), and printed its markup: the card keeps a 409×189 `image-container` with nothing in it and no background. A `--next=<css>` option on `text.mjs` or `measure.mjs` that clicks one selector repeatedly would make this a measuring command.
