---
date: 2026-12-06
ticket: 483
cost: one fix round, and re-deriving a gap the review estimated
followUp: none
---

## What happened

The first round copied Culture's "Join us" band to Careers and Our Team without measuring those two pages, and the table marked them "as Culture … matches". `Agent review` of d849129 sent it back: live spaces the band per page. The review gave Careers' stacked gap as "about 22px", but `measure.mjs` prints only each element's top, not its height. Careers' text has three lines of 21.66px at 390px (h2 y316 49px tall, p y365, a y430: 365 + 65 = 430), two of 24px at 640px (p y367, a y415) and two of 25.19px at 767px (p y368, a y419), so the gaps are 0px, not 22px.

## Workaround

Measured /careers/ and /who-we-are/our-team/ at 390, 640, 767, 768, 900 and 1023px, worked the gaps out from line heights and line counts at three widths, and checked ours with `measure.mjs --ours` (Careers p y365, a y430 at 390px, the same as live) and `tests/heading-row-placement.spec.ts`. Two more compound commands were refused as in `2026-12-06-483-shell-loops-and-grep-refused.md` (a `grep -v` with `--` in a pipe, and `cd` before `git`).
