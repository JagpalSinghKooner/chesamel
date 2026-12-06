---
role: developer
kind: coordinator-send-back
ticket: 85
pullRequest: 208
source: https://github.com/JagpalSinghKooner/chesamel/issues/607
author: chesamel-bot[bot]
date: 2026-12-06T09:54:21Z
---

# Coordinator send-back on #85

- Ticket: https://github.com/JagpalSinghKooner/chesamel/issues/85
- Pull request: https://github.com/JagpalSinghKooner/chesamel/pull/208
- Source: https://github.com/JagpalSinghKooner/chesamel/issues/607

The Coordinator's whole-request check sent this work back as #607.

## What to build

Bring the homepage's 'What's holding your business back?' cards (`src/components/organisms/home/Approach.astro`) to live's type sizes and spacing. #65 item 1 asks for every type style at every width as live's; #85 left these cards at Tailwind's `text-sm`.

The gap, from the Coordinator's check on the Preview at e246ddf (`node scripts/measure-live/measure.mjs /` on live, then with `--base=https://chesamel.pages.dev --tag=preview`):
- **The tags** ('/ change', '/ innovate', '/ improve'): live 16px/24px w500 at 1440 and 390. Preview 14px/20px.
- **The text under each title** ('We get to know your business…'): live 16px/24px w500 at 1440 and 390. Preview 14px/20px.
- **Spacing inside each card at 1440:** live puts the tag at y 242, the title (h3, 30px/33px, which already matches) at y 273 and the text at y 339. The Preview puts them at y 174, 202 and 280 (tag `mt-0`, title `mt-2`, text `mt-3`). Re-measure the tag-to-title and title-to-text gaps at 1440 and 390 and copy them.

Use Tailwind's classes where live's value is on the scale (16px/24px is `text-base`). Add a named token only where none fits.

## Settled decisions

- Every Settled decision on #65 applies: R1 copy live 1:1, R2 keep AA fixes, R4 Tailwind classes or named tokens in `@​theme static` (never round, never an arbitrary value), R5.
- The text colour stays `text-muted-on-dark` (an AA fallback under R2); only size, line height and spacing change.
- The Project Manager's answer on #85 (2 Dec): Tailwind's rules and classes for all responsive work; a phone value is live's 390px value below `lg`.

## Live measurements

As above. Re-measure with `measure.mjs /` at 1440 and 390 before building, and list each value in the pull request's table.

## Approved deviations from live

As on #65.

## Acceptance criteria

- [ ] On the Preview at 1440 and 390, the three cards' tags and text measure 16px/24px, as live's, and the tag-to-title and title-to-text gaps match live's. The pull request's table marks each one 'matches'
- [ ] Side-by-side screenshots of the homepage section, live and ours, at 1440 and 390
- [ ] `npm run check:toolkit`, Playwright and axe pass

## Out of scope

- The closing call-to-action band (register row 164, #480)
- The cards' slider behaviour and hover states (#70)
- ADR-0005's Rules text (a gate path, for the Project Manager)
