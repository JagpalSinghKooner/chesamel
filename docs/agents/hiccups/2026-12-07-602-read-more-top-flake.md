---
date: 2026-12-07
ticket: 602
cost: one extra local run, about 1 minute
followUp: none
---

## What happened

Running the touched specs for #602 (a dark Case Study slider's control colours, far down the Podcasts page), `tests/interactions-parity.spec.ts:142` ("Read more" grows the clamped description in place) failed once: `expect(await top()).toBe(before)` got 223, expected 222.0802001953125. Run alone with `--repeat-each=3` it passed all three times, so it is a sub-pixel read, not the change.

## Workaround

Re-ran it alone (`npx playwright test tests/interactions-parity.spec.ts -g "Read more" --repeat-each=3`: 3 passed). Not mine to change in this pull request (an existing test, a rule path).
