---
date: 2026-12-04
ticket: 342
cost: a re-measure of live and ours, and a blog post of each, to find the real differences
followUp: none
---

## What happened

The follow-up from #231 quoted `measure.mjs` y values as if they were page positions ("live's h1 ends at y 341, ours at y 230"; "About Chesamel" at y 415 against ours at y 995). `measure.mjs` gives each element's y relative to its top-level block, and the blocks differ: live's hero starts at the page's top under a fixed header, ours inside an `<article>` that starts under our 103px header, and live's description is in its own block while ours shares the article with the hero. In page terms the gaps were 8px (title, 1440), 13px (title, 390) and 4px (description, 1440), not the 111px and 580px the numbers suggested.

## Workaround

Added each block's own `y` (the `#n` line) to the element's y before comparing, for live and ours.
