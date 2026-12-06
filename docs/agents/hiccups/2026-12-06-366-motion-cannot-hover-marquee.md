---
date: 2026-12-06
ticket: 366
cost: about 10 minutes; no measured hover of our own Join us strip
followUp: none
---

## What happened

`node scripts/measure-live/motion.mjs --ours --select="[data-join-us-photo]" --shots /who-we-are/network/` listed no hover change on our strip photos (only the always-turning rings' transforms) and saved no hover screenshot, though the hover works. The script hovers with Playwright's `hover({ timeout: 2000 })`, which waits for the element to stand still and swallows the timeout, and our Join us strip is a Marquee that never stops moving with motion on. Live's strip stands still, so the same command measured live's hover.

## Workaround

The hover is checked by `tests/content-parity.spec.ts` instead, under reduced motion, where the Marquee is still: the caption's opacity 0 to 1, the frame's Indigo at 60% and the rings' opacity.
