---
date: 2026-12-05
ticket: 296
cost: about ten extra measuring runs to find live's real breakpoint
followUp: none
---

## What happened

The ticket's source (from #89's follow-up) said live shows 258px delivery tiles "at 600 and 767", implying a 600px breakpoint. Measuring showed live switches to two tiles at 500px (`measure.mjs --widths=490,500` printed one 441px slide, then two of 215px), so 599px is two-up too, and at 767px live's tiles are 335px (`measure.mjs --widths=767` printed `swiper-wrapper` widths 335,335,335), not 258px. The toolkit check also read the ticket number in a code comment (a `#` and three digits) as a hex colour.

## Workaround

Measured 390 to 1000px on live to find the switch, used Tailwind's `sm` (640px), the only breakpoint the rules allow below 768px, and registered the 500 to 639px difference. Kept ticket numbers out of the Component's comments.
