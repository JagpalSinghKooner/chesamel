---
date: 2026-12-07
ticket: 796
cost: a fix round, and three measuring runs
followUp: none
---

## What happened

The review of pull request #856 read live's phone ↗ link as dark grey from `measure.mjs --widths=390 /`, which printed `svg 315,101 56x56 fit fill 61,69,77 none`. That line is the svg's object-fit (`fill`), its inherited text `color` (61,69,77) and its own `fill` (`none`), so 61,69,77 paints nothing. It is easy to read "fill 61,69,77" as the icon's paint.

`colours.mjs --widths=390 /` gives each colour group only 3 sample elements, so it can't say which group a single svg's path belongs to. The square's outline was placeable: `svg-stroke 181,186,191 x1` is one `<rect>` at y3389, beside the "Latest Insights" h2 at y3368. The arrow wasn't: live's Indigo paint (`svg-fill 115,66,255 x50`, `svg-stroke 115,66,255 x27`) lists only the first 3 of each group, all elsewhere on the page.

## Workaround

`shots.mjs --widths=390 /` on live (`home_390_1.png`) shows the ↗ in Indigo inside the light-grey square, which settles the arrow's colour. The rect's stroke gives the border.
