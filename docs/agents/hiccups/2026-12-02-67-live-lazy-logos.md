---
date: 2026-12-02
ticket: 67
cost: about 10 minutes checking whether live's tiles have logos at all
followUp: none
---

## What happened

At 1440px, live's partner tiles came out empty in `shots.mjs` and `motion.mjs --shots`, and `measure.mjs` listed no `img` in them (0×0). Live loads those logos lazily, so the headless runs reached the tiles before the images loaded. At 390px the same screenshots showed the logos, centred at their files' own sizes.

## Workaround

Took the logo layout from the 390px screenshot and the files' own `width`/`height` (Google Cloud 80×64, Made in Britain 162×39). `compare.py`'s 1440 side-by-side shows live's tiles empty because of this, not because live has none.
