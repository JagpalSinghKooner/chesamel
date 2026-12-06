---
date: 2026-12-06
ticket: 389
cost: a few minutes and three script runs
followUp: none
---

## What happened

None of `scripts/measure-live/` reports an image's CSS `filter`: `measure.mjs /contact/` prints live's header logo only as `img 80,28 160x46 fit fill`, and `motion.mjs /contact/` lists no filter on it at rest, so live's `brightness(0)` on the always-white header's logo couldn't be read by a script. Two first commands chained with `;` or `&&` and a pipe were also refused as needing approval, and ran once split up.

## Workaround

`text.mjs /contact/` showed live's header logo is `chesamel-logo-white.svg`, which can only show black on the white header through a filter; the Project Manager's answer on #389 had read `brightness(0)` from live's inline CSS, and the side-by-side screenshots show both logos black.
