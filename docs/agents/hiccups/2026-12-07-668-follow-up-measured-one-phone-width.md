---
date: 2026-12-07
ticket: 668
cost: one extra measuring pass and a test rewrite, a few minutes
followUp: a follow-up item in #668's pull request (a Pillar's band from 768px to 1023px)
---

## What happened

The ticket came from #544's measurement at 390px only ("on phones"), while our band stacks up to 1023px. My first test asserted live's 390px photo height (466px) at 768px and 1023px too. `node scripts/measure-live/measure.mjs --widths=768,1000,1023 /services/digital-transformation/` showed live differs there: at 768px its photo is first but 918px tall (`figure 0,0 768x918`), and from about 782px it sits beside the text (`figure 530,0 470x638` at 1000px), so the 466px assertion would have pinned a value live doesn't have.

## Workaround

The test checks live's exact values at 390px and only the order (photo above the heading) at 768px and 1023px, and the two wider differences went into the register row and a follow-up item. A follow-up measured at one phone width is worth re-measuring at 768px and just under 1024px before writing its test.
