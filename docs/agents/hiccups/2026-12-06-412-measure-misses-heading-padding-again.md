---
date: 2026-12-06
ticket: 412
cost: about 10 minutes and one extra measure.mjs run at six widths
followUp: none
---

## What happened

The same gap as #297's hiccup (`2026-12-05-297-measure-misses-heading-padding.md`), on another page. #386's follow-up gave live's gap after an open role's description heading as 59px at 1440px and 38px on phones, reading the h2 as "57.2px tall" from its line height, since `measure.mjs` prints an element's top and margins but not its height or padding. The two numbers didn't fit a fixed margin, so the cause had to be found again: live's h2 `padding-bottom`, `min(2vw, 40px)`, the token #297 already made (`--spacing-section-text`).

## Workaround

Ran `measure.mjs --widths=600,768,1024,1280,1920,2560 /careers/account-director/` and worked out the extra space under each heading's line (12, 15.5, 20, 25.8, 38.8 and 39.8px): 2vw, stopping at 40px. Then found #297's token by searching `global.css` for `vw`. `measure.mjs` printing each heading's height and padding would have shown it in the first run.
