---
date: 2026-12-09
ticket: 1093
cost: a few minutes and one extra build; a new theme role instead of the existing `outline` tone
followUp: none
---

## What happened

The ticket's source, #1032's 1440 side-by-side, said live's "Partner with us" is "an outline button with white text". Measuring live showed its text is grey, rgb(181 186 191), turning white only on hover, with its ↗ staying Indigo. `node scripts/measure-live/colours.mjs --widths=1440 /who-we-are/network/` printed `text 181,186,191 on 20,31,38 20px w600`. `motion.mjs "--select=a[href*='contact']" /who-we-are/network/` printed `color rgb(181, 186, 191) -> rgb(255, 255, 255)`. The first build, using the existing `outline` tone (white text, white ↗), only looked right in a side-by-side screenshot.

## Workaround

Followed live, as the ticket's acceptance criterion asks ("matches live in ... colours"). That meant a new `outline-muted` button tone with a new theme role, `button-outline-muted-foreground`. A colour named from a screenshot is worth checking with `colours.mjs` or `motion.mjs` before building on it.
