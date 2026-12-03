---
date: 2026-12-03
ticket: 94
cost: about 15 minutes and a temporary probe test
followUp: none
---

## What happened

`node scripts/measure-live/motion.mjs --ours --click='[data-team-directory] summary' /who-we-are/our-team/` printed `still open after Escape and a second click: reloaded the page` for both Founders, so it couldn't time our bio's closing. A probe clicking the same summary twice found the details closed (`open: false`, `checkVisibility()` false, `::details-content` `content-visibility: hidden`), and `tests/team-bio.spec.ts` closes it by mouse and keyboard. Unverified: why the script sees it as open; it may count an element that appeared at the same time (a section revealed while scrolling) among what the click opened.

## Workaround

The closing is checked by the new tests instead, and its timing by the `::details-content` transition (block-size 0.3s ease) the tests read.
