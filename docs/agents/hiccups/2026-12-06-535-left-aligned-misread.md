---
date: 2026-12-06
ticket: 535
cost: one extra screenshot round, a few minutes
followUp: none
---

## What happened

The ticket (a follow-up from #480) asked for What We Do's call to action "left-aligned", read from `measure.mjs /what-we-do/` printing the heading and text at `x 80`. That `x` is the left edge of the block's box, not where its text sits: live's `shots.mjs /what-we-do/` shows the heading, text and buttons centred at 1440px (the buttons' row starts at x 558, centred in the 1280px content) and left on phones, which is what ours already did.

## Workaround

I kept ours centred from `sm` and left on phones, as live's, and the new test checks it. Before writing an alignment from `measure.mjs`, check the screenshot or the buttons' `lefts`: an element's `x` alone can't tell left from centred text.
