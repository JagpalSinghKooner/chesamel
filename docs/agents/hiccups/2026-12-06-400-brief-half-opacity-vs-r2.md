---
date: 2026-12-06
ticket: 400
cost: a choice between the Design Brief and a settled decision, and a throwaway test to read live's markup
followUp: the decide follow-up #399's Brief opened ("Breadcrumb steps at half opacity on phones fail AA contrast")
---

## What happened

#399's Brief gave `max-md:opacity-50` on the breadcrumb's steps under the Project Manager's option (a), but the ticket's R2 keeps contrast fixes and `tests/breadcrumb-colours.spec.ts` runs axe on the strip at 390px, which the half opacity fails (about 1.8:1 to 3.3:1). The Brief flagged the same conflict as a `decide` follow-up, whose number isn't in the Developer's context file. Separately, no `scripts/measure-live/` script prints an SVG's markup unless hovering changes the SVG itself, so live's chevron path (`M1 1L5 5L9 1`, 10 x 6) and its `breadcrumbs/frontend.js` could only be read with a throwaway Playwright spec loading live, removed before committing.

## Workaround

Built everything else from the Brief, kept the steps opaque (R2, the existing test unchanged) and listed it in `docs/changes-from-live.md` for the decide follow-up. A `--markup=<css>` option on `motion.mjs` or `text.mjs` would save the throwaway spec next time.
