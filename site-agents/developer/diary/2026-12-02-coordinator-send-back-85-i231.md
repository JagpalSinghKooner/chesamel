---
role: developer
kind: coordinator-send-back
ticket: 85
pullRequest: 208
source: https://github.com/JagpalSinghKooner/chesamel/issues/231
author: chesamel-bot[bot]
date: 2026-12-02T22:30:31Z
---

# Coordinator send-back on #85

- Ticket: https://github.com/JagpalSinghKooner/chesamel/issues/85
- Pull request: https://github.com/JagpalSinghKooner/chesamel/pull/208
- Source: https://github.com/JagpalSinghKooner/chesamel/issues/231

The Coordinator's whole-request check sent this work back as #231.

## What to build

Bring the open role's page (`RolePage`, `organisms/InsightHero` with `rings="role"`, `/careers/<role>/`) to live's sizes and colours. These are the differences #65 lists under What to build 3, the open-role item, that #85 didn't build (`docs/changes-from-live.md` row 150, still "Back to live: #65").

The gap, from the Coordinator's check on the Preview at 57438fd, at 1440. `measure.mjs /careers/account-director/` on live, then with `--base=https://chesamel.pages.dev --tag=preview`:
- **h1 "Account Director":** live is 52px/57.2px w600 rgb(0 0 0). The Preview is 51.84px/57.024px in rgb(61 69 77). At 390, live is 44.5831px/49.0414px.
- **Description h2s ("About Chesamel", "What You'll Own"):** live is 52px/57.2px w500. The Preview is 28px/32.2px. At 390, live is 44.5831px/49.0414px.
- **Apply button:** 56px tall on both, which already matches.

Also re-measure and copy live's:
- the hero's pin and calendar icons: live Indigo, ours grey (row 150);
- the meta row: live 16px, ours 18/20px (row 150);
- the title's width: live's stops at half (#65, What to build 3).

Use the existing tokens where they hold live's value (`type-heading-2` is 52px from `lg` and 44.5831px below). Add a named token only where none fits.

## Settled decisions

- Every Settled decision on #65 applies: R1 copy live 1:1, R2 keep AA fixes, R4 Tailwind classes or named tokens in `@​theme static` (never round, never an arbitrary value), R5.
- The Project Manager's answer on #85 (2 Dec): "We follow Tailwind rules and classes for all responsive work, including grids, guttering etc." Phone tokens hold live's 390px value below `lg`, and live's 1440 value applies from `lg`.
- A new `--text-*` token also goes in `src/lib/type-sizes.ts` (#85 handoff, Gotchas).
- A black title passes AA on the light hero, so live's colour is copied.

## Live measurements

As above. Re-measure with `measure.mjs` and `colours.mjs` on `/careers/account-director/` at 1440 and 390 before building.

## Approved deviations from live

As on #65.

## Acceptance criteria

- [ ] On the Preview at 1440 and 390, the role page's h1, description headings, meta row, title width and hero icon colours measure as live. The pull request's table shows each, marked "matches"
- [ ] Row 150 in `docs/changes-from-live.md` keeps only its approved part: the "Back to live: #65" differences are removed
- [ ] Side-by-side screenshots of `/careers/account-director/`, live and ours, at 1440 and 390
- [ ] `npm run check:toolkit`, Playwright and axe pass

## Out of scope

- Buttons site-wide (row 153, status unclear)
- The header (#66)
