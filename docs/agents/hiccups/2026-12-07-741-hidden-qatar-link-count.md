---
date: 2026-12-07
ticket: 741
cost: one failed local Playwright run, a few minutes
followUp: none
---

## What happened

Hiding "Where we are"'s country list from 1024px (`lg:hidden`) failed `tests/header-mega-menu.spec.ts`'s "no Qatar link is marked as Arabic" test, which counted only the visible Qatar links on the homepage at Playwright's 1280px desktop viewport and expected more than one; the homepage's Qatar link was the second.

## Workaround

The test now counts hidden links too (`includeHidden: true`), so it still checks every Qatar link on the page, the phone menu's and "Where we are"'s included, for its address and no `hreflang`.
