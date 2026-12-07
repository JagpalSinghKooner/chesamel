---
date: 2026-12-07
ticket: 564
cost: two extra runs of the measuring script and a Playwright test to cover the gap, a few minutes
followUp: none
---

## What happened

`node scripts/measure-live/motion.mjs --select=path.USA /` hovered the world map's grey dots at 1440px (40 of them, `fill rgb(127, 132, 140) -> rgb(194, 240, 15)`), but printed `(0 hovered)` at 390px, on live and on ours (`"--select=[data-office-dots] circle" --ours /`). The dots are about 2.4px across at 390px. Unverified: that the script skips elements that small; it printed no reason. So the script can't show whether live's dots turn Lime on hover at 390px. Separately, the first try at ours, `--select=[data-office-dots]>circle` unquoted, was refused by the runner ("Redirect has multiple targets"), since `>` reads as a redirect; a quoted `"--select=[data-office-dots] circle"` ran.

## Workaround

`tests/world-map-hover.spec.ts` hovers a dot on our build at 390px and 1440px with Playwright and checks it turns Lime. Live's 390px hover is taken from the same CSS rule that works at 1440px: live's `path.USA` transition (`fill 0.3s ease`) is listed at both widths in the same `motion.mjs` run.
