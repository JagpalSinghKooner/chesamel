---
date: 2026-12-03
ticket: 87
cost: about 10 minutes and a debug spec, deleted before the commit
followUp: none
---

## What happened

`motion.mjs --ours /` and a new test hovering the Qatar link showed the homepage header still dark under the pointer. The header turned white only on `pointerenter`, and `motion.mjs` (and Playwright, whose mouse starts at 0,0) move the pointer onto the header before any listener sees it enter, so it never entered. `tests/section-layouts.spec.ts` passed because it moves the mouse away first.

## Workaround

The header also listens to `pointerover`, so a pointer already over it counts (#87).
