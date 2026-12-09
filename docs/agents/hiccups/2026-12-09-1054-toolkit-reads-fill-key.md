---
date: 2026-12-09
ticket: 1054
cost: one extra run of npm run check:toolkit
followUp: none
---

## What happened

`npm run check:toolkit` refused `Approach.astro`'s steps list with `colour-keyword` once each step gained a `fill: 'bg-primary'` key for its number box's hover fill. The check's `COLOUR_PROPERTY` pattern reads any `fill:` (as well as `color:`, `background:`, `stroke:` and the rest) followed by a word as a CSS colour keyword, so an object key with a Tailwind class for its value looks like `fill: red`. The same run also refused a code comment quoting live's measured colours (`colour-function`), as #886's hiccup found.

## Workaround

The key is named `hoverBox` instead, and the comment names the colours by role. Any data object in a Component should avoid naming a key after a CSS colour property.
