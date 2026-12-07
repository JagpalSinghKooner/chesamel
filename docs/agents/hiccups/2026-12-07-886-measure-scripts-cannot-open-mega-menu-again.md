---
date: 2026-12-07
ticket: 886
cost: about 10 minutes and two throwaway Playwright specs
followUp: none (same cause as docs/agents/hiccups/2026-12-07-846-measure-scripts-cannot-open-mega-menu.md, whose follow-up item in #846's pull request covers it)
---

## What happened

The Design Brief (#885) left the divider's height "Unverified: 85.5px", because `motion.mjs --text=.child-menu-inner /` printed only the `::before`'s left, width, background and opacity. No `scripts/measure-live/` script opens live's mega menu, so none could read the divider's top and height, or show the open panel in `shots.mjs`.

## Workaround

A throwaway spec under `tests/` (never committed), run with `npx playwright test`, hovered `li:has(.child-menu-inner)` on live `/` at 1440 and read `getComputedStyle(inner, '::before')`: `top 40px`, `bottom 40px`, `height 49px` inside the panel's 40px padding, so live's divider spans the columns row rather than a fixed height. A second throwaway spec took the open-menu screenshots of live and ours. This is the second ticket in a day to need this, as #846 did.
