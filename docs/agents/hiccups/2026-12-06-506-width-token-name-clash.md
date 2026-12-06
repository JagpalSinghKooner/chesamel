---
date: 2026-12-06
ticket: 506
cost: one rebuild and re-measure, and a few refused commands
followUp: none
---

## What happened

A `--spacing-step-slider` and a `--container-step-slider` token in `global.css` shared a name, and Tailwind's `w-step-slider` took the spacing one (`calc(640px - 45vw)`), so the slider measured 280px wide at 800px instead of live's 342px (`measure.mjs --ours --widths=800 /industries/finance/`). Separately, `awk`, `sed -i`, a `for` loop and `$(…)` in a command were refused as "requires approval", so reading one band out of the measure output and renaming tokens took the Read and Edit tools instead.

## Workaround

Renamed the spacing tokens (`--spacing-step-slider-start`, `-start-wide`) so each utility has one token to resolve, rebuilt and re-measured. A width token and a margin token never share a name.
