---
date: 2026-12-05
ticket: 383
cost: a merge conflict and a token reworked in fix round 1, about fifteen minutes
followUp: none
---

## What happened

Fix round 1 merged `main` first and conflicted with #384 (f3a946c) in `src/styles/global.css` and register row 150 of `docs/changes-from-live.md`. #384's `--spacing-role-apply` was worked out under the side column heading's old 28px line, so with this pull request's 30px line from 1024px (27.22px on phones) the Apply button would sit 2px past live at 1440px and 1.3px short at 768px, and `tests/role-apply-gap.spec.ts` (±1px) would fail. Two open tickets changed the same side column, each measured against the other's old state.

## Workaround

Changed `--spacing-role-apply`'s intercept from 15px to 16px (the phone heading line) and added `--spacing-role-apply-wide` (13px at 1440px, the same slope) for `lg:`. `measure.mjs --ours --widths=390,768,1024,1440,1920 /careers/account-director/` printed the button 43, 44, 50, 59 and 69px under the heading's top (live 43, 45, 50, 59 and 67px), and `tests/role-apply-gap.spec.ts` passed.
