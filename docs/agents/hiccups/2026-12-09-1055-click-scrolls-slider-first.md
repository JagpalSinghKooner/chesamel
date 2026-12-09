---
date: 2026-12-09
ticket: 1055
cost: About ten minutes reading live's and ours' tap boxes, and a test that taps by coordinates instead of Playwright's tap()
followUp: none
---

## What happened

`motion.mjs --click` and Playwright's own `tap()` and `click()` first scroll a half-hidden slider card into view, which moves the slider's `overflow: hidden` viewport natively before the page's own script runs. So the boxes `motion.mjs "--click=.swiper-slide:has(h3)" --widths=390 /` prints after a tap (live's cards 2 and 3 both at text left 132) show where Playwright's scroll plus the slider's glide left a card, not where a finger's tap leaves it; `--ours` printed card 2's text at left -205 for the same reason.

## Workaround

Took only the transition `motion.mjs` printed (live's `swiper-wrapper` `transition transform 3000ms linear`, and ours' row the same) as evidence, and wrote `tests/home-steps-tap-glide.spec.ts` to tap the showing part of a card with `page.touchscreen.tap(x, y)`, which doesn't scroll first.
