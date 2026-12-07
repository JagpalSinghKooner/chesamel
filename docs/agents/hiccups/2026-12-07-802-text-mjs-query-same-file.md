---
date: 2026-12-07
ticket: 802
cost: two wasted text.mjs runs, about two minutes
followUp: none
---

## What happened

To read live's alt text on older Case Study cards, `node scripts/measure-live/text.mjs /insights/our-work/page/2/` (and pages 3 to 5) was run first: each printed the same four newest cards as `/insights/our-work/` (the "Google Financial Services Series" image first, line 84 of each output), because live's Our Work listing pages by script, not by address, as #707's hiccup found for the Blog listing.

Then `node scripts/measure-live/text.mjs "/insights/our-work/?pages=2" "/insights/our-work/?pages=11"` printed `Wrote …/out/text/live/insights_our-work_ (292 lines)` twice: the script drops the query string from the output file's name, so the second page overwrote the first, and only `?pages=11` was left to read (its first line, `# https://chesamel.com/insights/our-work/?pages=11`).

## Workaround

Run one `?pages=<n>` address per call and read the file before the next. Live's Our Work listing takes `?pages=<n>` (page 11 printed the four oldest cards, "Enabling-predictive-maintenance-2.png" first).
