---
date: 2026-12-07
ticket: 791
cost: a few minutes checking the ready-made diff hunk by hand before setting it aside
followUp: none
---

## What happened

The local window's ready-made diff on #791 (made against `main` at b656f30b) carried, beside the Preview wait, hunks that had nothing to do with the ticket: it deleted `docs/agents/hiccups/2026-12-07-706-reduced-motion-transition-broke-slider-remeasure.md` and `tests/latest-insights-slider.spec.ts`, took `transition-none` back off the Slider's row in `src/components/molecules/Slider.astro`, and changed a status cell in `docs/changes-from-live.md`. Applied as it stood, it would have undone #706's fix (PR #784) and touched `src/**`, which is outside the Harness Developer's scope. It looks as if the window's branch was behind #706 when it took the diff. The diff also left the deploy retry out, which the Project Manager then settled as option A, so it wasn't the change to build anyway.

## Workaround

Built option A from `main` at 09b9508 instead, taking only the Preview wait's idea from the diff, and touched none of the unrelated files.
