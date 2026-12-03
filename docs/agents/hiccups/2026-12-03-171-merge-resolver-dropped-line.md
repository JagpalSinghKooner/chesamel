---
date: 2026-12-03
ticket: 171
cost: one failed test run and a re-check of the merge
followUp: none
---

## What happened

Merging `main` (#243, `Behind main`) into `171-loud-failures` conflicted in `.github/agents/review-rules.ts`. A local window resolved the conflicts with a script that matched hunks by their text. Two hunks both contained `do: 'escalate'`, so the script kept only `main`'s side of the second one, and the line `if (o.outcome === 'blocked') return { do: 'escalate', why: 'blocked' }` in `nextAction` was dropped. `npm run check` passed. Only `tests/site-agents-required-steps.spec.ts` caught it ("verdict.ts: the review job's own summary blocks a pass too" expected `needs-human`, received none).

## Workaround

Restored the line by hand and re-ran the touched specs: 233 passed. Resolve engine-file conflicts hunk by hunk, then run every spec that covers the file, not only the type check.
