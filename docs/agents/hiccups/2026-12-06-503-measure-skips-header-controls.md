---
date: 2026-12-06
ticket: 503
cost: a throwaway Playwright spec and a few minutes to read the header controls' sizes
followUp: none
---

## What happened

`node scripts/measure-live/measure.mjs --widths=1024,1280 /what-we-do/` prints live's header row (`navigation-inner … widths 101,489,256`) but no line for the Qatar link, the search button or "Let’s Talk", so their padding, gap and text size weren't in its output; on ours it prints no header row at all, because the controls sit in an `lg:contents` box. A shell chain writing the build log to a file was also refused once as "requires approval".

## Workaround

Read the controls on live with a throwaway Playwright spec (deleted before committing) through `npx playwright test`, and checked ours with the new `tests/header-controls-below-xl.spec.ts`.
