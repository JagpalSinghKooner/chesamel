---
date: 2026-12-07
ticket: 554
cost: one red Build and test on pull request #705 and a fix round
followUp: none
---

## What happened

The ticket's follow-up source asked for live's grey text rgb(127 132 140) on the homepage's Latest Insights shortcuts. The build copied it and ran only the band's own specs, but at 20px that grey is 3.45:1 on the band's rgb(245 245 245) (3.2:1 in the brand palette's #eceded), so `tests/a11y.spec.ts` and `tests/theme.spec.ts` failed on `/` in CI.

## Workaround

The fix round ran both specs, found the `color-contrast` violation, and gave the shortcuts a new `shortcut-text` role: live's grey moved toward black just far enough to pass (ADR-0006, ADR-0008 R2). Before copying a live grey onto text under 24px, run `tests/a11y.spec.ts` and `tests/theme.spec.ts` for the page.
