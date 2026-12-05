---
date: 2026-12-05
ticket: 408
cost: a few minutes, and the pull request waits for the Project Manager's approval
followUp: none
---

## What happened

Two things in the way of a change visible only above about 1810px wide:

- `scripts/measure-live/shots.mjs` takes its widths only from `WIDTHS=…` in front of the command (`const widths = (process.env.WIDTHS ?? '1440,390')`), which a Site Agent can't use (the run rules refuse `BASE=…`-style prefixes, #153), and it has no `--widths` flag as `measure.mjs` does (#67). So the screenshots could only be taken at 1440 and 390, where this change shows nothing.
- The ticket names `--spacing-role-apply`, but the gap from lg is set by `--spacing-role-apply-wide` (`RolePage.astro:60`, `lg:pt-role-apply-wide`), another line inside `global.css`'s `@theme static` block. Changing an existing line there is a core Design System token change, so the `Policy check` waits for the Project Manager's approval even on a copy-live follow-up.

## Workaround

Took the 1440 and 390 screenshots as the Required step asks, and gave the evidence for the wide widths as `measure.mjs --widths=…` output (live and `--ours`) and a new test, `tests/role-apply-gap-wide.spec.ts`. Changed `--spacing-role-apply-wide`, the line that sets the gap from lg, in place rather than adding a second token at the end of the block, and left `--spacing-role-apply` (below lg) as it was; the pull request waits for approval.
