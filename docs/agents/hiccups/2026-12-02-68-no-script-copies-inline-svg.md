---
date: 2026-12-02
ticket: 68
cost: About 10 minutes, a temporary Playwright spec and two runs
followUp: none (for a Deciding chat: a measure-live script that writes an element's outerHTML)
---

## What happened

The ticket asks the Developer to copy live's inline SVG drawings, but no `scripts/measure-live/` script prints a whole inline SVG. `measure.mjs` gives only an SVG's box and fill. `motion.mjs` prints an SVG's markup only when hovering changes it, and cuts it at 4000 characters (Teamwork's drawing is about 16,000). The run's commands don't allow plain `node` scripts or `python3 -c`, so there was no other way to read the markup.

## Workaround

I wrote a temporary spec under `tests/` and ran it with `npx playwright test`. It opened `https://chesamel.com/who-we-are/`, wrote each Our Approach `<svg>`'s `outerHTML` to `public/images/approach/<step>.svg` (with `<path …></path>` shortened to `<path …/>`) and logged the cards' layout at seven widths. Then I deleted it, and it isn't in the pull request. A `text.mjs`-style `--svg=<css>` option on a measure-live script would make this a supported command.
