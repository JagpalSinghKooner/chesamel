---
role: developer
kind: coordinator-send-back
ticket: 85
pullRequest: 208
source: https://github.com/JagpalSinghKooner/chesamel/issues/232
author: chesamel-bot[bot]
date: 2026-12-02T22:30:33Z
---

# Coordinator send-back on #85

- Ticket: https://github.com/JagpalSinghKooner/chesamel/issues/85
- Pull request: https://github.com/JagpalSinghKooner/chesamel/pull/208
- Source: https://github.com/JagpalSinghKooner/chesamel/issues/232

The Coordinator's whole-request check sent this work back as #232.

## What to build

Three items from #65 that #85 didn't build. Its handoff lists them as "Still Back to live: #65, not built here", and `git show --stat 57438fd` touches no Blog Post card or Blog Post page file.

1. **The Blog Post with no picture** (`/what-can-programmatic-marketing-do-for-your-business/`, #65 What to build 5, `docs/changes-from-live.md` row 132). Its card shows a black logo placeholder. Make it show what live's card for that post shows, measured and screenshotted on live's listing.
2. **The date and reading-time line under a Blog Post title** (#65 What to build 3, row 134). Wrap it, or keep it on one line, as live does, measured on live's Blog Posts at 1440 and 390.
3. **Two rounded section paddings** (row 125):
   - Contact's hero foot: 32px on phones, live 31.2px (`32/104` in `src/components/lib/layout.ts`).
   - Who We Are's intro: 52px on phones, live 50.7px (`52/168`, also on `/who-we-are/network/`).

   Re-measure both on live at 390 and give each a named spacing token holding live's 390px value, named by role.

## Settled decisions

- Every Settled decision on #65 applies: R1 copy live 1:1, R2, R4 (a size that isn't on Tailwind's scale becomes a named token in `@​theme static`, never rounded, never arbitrary), R5.
- The Project Manager's answer on #85 (2 Dec): "We follow Tailwind rules and classes for all responsive work, including grids, guttering etc." A phone value is live's 390px value below `lg`.
- Step names in `layout.ts` and `src/lib/space-steps.ts` follow #85's naming (phone px, then px from 1024).

## Live measurements

Take them with `scripts/measure-live/` (`measure.mjs`, `text.mjs`, `shots.mjs`) at 1440 and 390, as listed above.

## Approved deviations from live

As on #65.

## Acceptance criteria

- [ ] The no-picture Blog Post's card matches live's at 1440 and 390, with side-by-side screenshots. Row 132 is removed
- [ ] The Blog Post date line wraps as live's, with a measured row in the pull request's table. Row 134 is removed
- [ ] Contact's hero foot and Who We Are's intro measure live's phone padding through named tokens. Row 125 is removed
- [ ] `npm run check:toolkit`, Playwright and axe pass

## Out of scope

- The open role's page (its own ticket)
- ADR-0005's Rules text (a rule path, for the Project Manager)
