---
date: 2026-12-07
ticket: 779
cost: about ten minutes
followUp: none
---

## What happened

The ticket names #533's Design Brief as its source ("motion.mjs --text /careers/, measure.mjs /careers/ and /what-we-do/"), but the Brief isn't in the run's context: #533 is closed, and the context lists it only by title among #70's closed sub-issues. Which bands carry the "/" line, and what the cover does, had to be measured again. The same gap as `2026-12-07-764-brief-not-in-context.md`.

## Workaround

Measured live with `node scripts/measure-live/motion.mjs --select=h2 "--text=.seoworks-call-to-action p"` on /careers/, /, /industries/, /who-we-are/network/, /who-we-are/our-team/ and /what-we-do/ (the `::after` cover's `left` and `width` going to 0 over `1200ms ease` on every lime band, nothing on What We Do's grey one), and `text.mjs /insights/podcasts/` (its "Feature on our podcast" band is no `seoworks-call-to-action`, so no "/"). A follow-up opened from a Brief could copy the Brief's item text into its body, or the context step could include the source ticket's Brief comment.
