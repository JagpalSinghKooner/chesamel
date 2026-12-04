---
date: 2026-12-04
ticket: 271
cost: one throwaway Playwright spec and a run of it, plus one flaky test run
followUp: none
---

## What happened

To find the width where live's header logo changes size, I wrote a throwaway Playwright spec that read live's header `img` at eleven widths, ran it with `npx playwright test`, and deleted it. Only afterwards did I find, in `2026-12-02-67-widths-env-refused.md`, that `measure.mjs` takes `--widths=…` as a flag. `node scripts/measure-live/measure.mjs --widths=1023,1024,1248,1440 /what-we-do/` gave the same answer (`img 51,19 120x35` at 1023px, `img 51,38 101x29` at 1024px, `img 62,33 140x41` at 1248px). `docs/agents/handoff.md`'s "Measuring live" says the scripts take `WIDTHS`, but not that `measure.mjs` also takes `--widths`.

Separately, `tests/section-layouts.spec.ts`'s "Our Network shows its partners nine to a page" failed once (the first card's top at 102.86px against the header's bottom at 103px). It then passed with `--repeat-each=3` on the same build, and on `main`.

## Workaround

Used `measure.mjs --widths` as the evidence. Treated the Our Network failure as flaky after it passed three times in a row.
