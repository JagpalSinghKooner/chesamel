---
date: 2026-12-07
ticket: 874
cost: About 5 minutes, a temporary Playwright spec and two runs
followUp: none (same cause as docs/agents/hiccups/2026-12-02-68-no-script-copies-inline-svg.md: a measure-live option that writes an element's outerHTML)
---

## What happened

#873's Brief asked for live's Get Directions pin path data copied from its inline SVG, but still no `scripts/measure-live/` script prints an element's markup (`measure.mjs` gives only `svg 245,491 15x22 fit fill`). The first run of the temporary spec also failed with `ENOENT` writing into `scripts/measure-live/out/`, which didn't exist yet on a fresh checkout.

## Workaround

As on #68: a temporary spec under `tests/` opened `https://chesamel.com/contact/`, wrote the `.has-neutral-medium-grey-border-color` box's `outerHTML` to `.site-agent/`, and was deleted with `git clean` before the commit. The five `<path>`s went into `public/images/google-maps-pin.svg` unchanged.
