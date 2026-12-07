---
date: 2026-12-07
ticket: 846
cost: about 15 minutes and three throwaway Playwright specs
followUp: a `decide` follow-up item in #846's pull request (a motion.mjs option that keeps a menu open while it hovers)
---

## What happened

The ticket asked for live's hover on a mega menu panel link with the section open, but none of the `scripts/measure-live/` scripts can open live's mega menu first. `motion.mjs "--select=a:has(.child-link-button), .child-link-button" /what-we-do/` printed "(24 hovered)" and no change at all: the panels were closed. Live's sections open on hover only from 1024px, and `--click` skips them as links to another page. `shots.mjs` takes the page with the menu closed, so its side-by-sides don't show the panel either.

## Workaround

A throwaway spec under `tests/` (never committed), run with `npx playwright test`, opened live's section by hovering `a.parent-menu-link` and then read the link, its `.child-link-button` and the arrow's `path` at rest, 100ms into the hover and after it. It also listed live's stylesheet rules naming `child-link-button` and took the open-menu screenshots of live and ours. A `motion.mjs` option to hover one element and keep the pointer there while hovering others (for example `--open=<css>`) would let a measuring script do this.
