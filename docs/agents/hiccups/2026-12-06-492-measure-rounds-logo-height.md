---
date: 2026-12-06
ticket: 492
cost: about 15 minutes and a throwaway probe spec
followUp: none
---

## What happened

`measure.mjs` prints every box rounded to whole pixels (`Math.round`), so live's header logo read `120x35` and ours `120x34` at 390px without showing why: live's is 34.8125px and ours was 34.38px. The cause, live's logo file framed `0 0 162 47` against our lockup's `0.267 0 161.447 46.258`, needed live's SVG itself, which none of the `scripts/measure-live/` scripts print (`text.mjs` lists images in the page body, not the header's logo).

## Workaround

Measured live at 15 widths (`measure.mjs --widths=…`) to bound the ratio (0.2896 to 0.2915; 47/162 is 0.2901), then confirmed it with a throwaway Playwright spec, run with `npx playwright test` and never committed, that read live's header `img` (`getBoundingClientRect`, `naturalWidth`) and fetched its SVG's first line. A `measure.mjs` option printing fractional sizes, or an image's `src`, would have answered it in one run.
