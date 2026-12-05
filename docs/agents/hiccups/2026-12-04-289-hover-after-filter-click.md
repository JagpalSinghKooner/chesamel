---
date: 2026-12-04
ticket: 289
cost: a fix round (the Reviewer sent back an Unverified claim about live's photo files), and about 20 minutes finding a way to check it
followUp: none
---

## What happened

The Reviewer asked to hover a Team Member card whose photo is opaque on live with `motion.mjs --shots`. Live's Our Team page shows only the Founders until a team filter is clicked and loads the other cards then, and `motion.mjs` hovers before it clicks (a `--click` chain runs after the hover pass, and `--shots` doesn't apply to a chain), so `--select='.team-member-card .image-container:has(img[src*="Dilshan-Swaris"])'` printed "(0 hovered)". The measure scripts can't fetch an image file either.

## Workaround

A temporary Playwright spec (not committed) fetched every Team Member photo file from our build and from live with Playwright's request context and compared size, SHA-256 and alpha: all 73 are byte-identical, and the same 17 have no transparent pixel on both. The spec was deleted before committing. A `motion.mjs` option to run a `--click` chain before the hover pass would make this a one-line check.
