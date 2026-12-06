---
date: 2026-12-06
ticket: 319
cost: a send-back and a re-measure, about 20 minutes
followUp: none
---

## What happened

#396 (PR #491) removed the register row for the dark look's logo at the breadcrumb flip as matching live, citing `motion.mjs --select=body /what-we-do/`, which printed `inside <img block.w-full.h-auto>: filter brightness(0) -> none`. That output is the hover check: `motion.mjs` moves the pointer into live's header (turning it white) and then out, so it measures the header under the pointer, not the flip. A Playwright probe for #319 (pointer at the window's foot, scrolled to 400, 800, 1200 and 2000 at 1440 and 390) read live's `section.seoworks-navigation` with `light-header` and a white background, and its one `img` (`chesamel-logo-white.svg`) at `filter: none` every time. The two measurements disagreed, and #319's pull request was sent back for citing a row `main` had removed.

## Workaround

The fix round put the row back with both measurements and kept the `decide` follow-up item, naming #396 and PR #491. `motion.mjs`'s hover lines on a dark-look page describe the header under the pointer; to measure the flip, scroll with the pointer outside the header and read `getComputedStyle` directly.
