---
date: 2026-12-07
ticket: 565
cost: one screenshot pass to settle which of two sizes was the photo, a few minutes
followUp: none
---

## What happened

The ticket's source gave live's Office card photo as "413x200", the `img` line of `node scripts/measure-live/measure.mjs /contact/`. The same output also prints `figure 80,231 413x188` at 1440px and `figure 20,240 351x160` at 390px, with the `img` still 200px tall at both widths, so the image is taller than the figure that holds it. Copying 413x200 would have made our photos 12px (1440px) and 40px (390px) taller than live's. `node scripts/measure-live/shots.mjs /contact/` showed the photo ending where the figure ends (y 1778 to about 1966 at 1440px, 188px), with the card's white content right under it.

## Workaround

Copied both: the image is 200px tall (`h-50`) inside an 11:5 box with `overflow-hidden` (live's 413x188 and 351x160), so the visible photo and its crop match live. When `measure.mjs` prints a `figure` and an `img` of different heights, check a screenshot to see which one you can see.
