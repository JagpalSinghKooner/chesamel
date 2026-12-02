---
date: 2026-12-02
ticket: 69
cost: one fix round (Build and test red on e02c5f9)
followUp: none
---

## What happened

`tests/careers-sorting.spec.ts`'s "Sorting and the count sit where live has them" passed alone but failed in CI's shard. It read the Sorting control's, the count's and the grid's boxes with three separate `boundingBox()` calls while the Careers Section was still rising 2rem into place (the scroll reveal in `global.css`, 0.7s). Each box was read at a different point in the rise, so the gaps came out short: `npx playwright test tests/careers-sorting.spec.ts -g "sit where" --repeat-each=15 --workers=4` printed 55.71 for the expected 60 at 1440px, and 14.03 for the expected 20 at 390px.

## Workaround

The test now sets `reducedMotion: 'reduce'` before loading the page and reads all three boxes in one `evaluate`, so they come from the same frame. The same run then passed 150 of 150. Any new test that measures gaps between elements in a revealing Section should do the same.
