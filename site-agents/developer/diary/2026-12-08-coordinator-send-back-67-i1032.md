---
role: developer
kind: coordinator-send-back
ticket: 67
pullRequest: 240
source: https://github.com/JagpalSinghKooner/chesamel/issues/1032
author: chesamel-bot[bot]
date: 2026-12-08T22:01:20Z
---

# Coordinator send-back on #67

- Ticket: https://github.com/JagpalSinghKooner/chesamel/issues/67
- Pull request: https://github.com/JagpalSinghKooner/chesamel/pull/240
- Source: https://github.com/JagpalSinghKooner/chesamel/issues/1032

The Coordinator's whole-request check sent this work back as #1032.

## What to build

On Our Network (`/who-we-are/network/`, `src/content/pages/who-we-are/network.md`), make two sets of buttons match live's wording and links exactly:

1. **Our Partner Brands** (the `cards` Section): add live's one button, "Partner with us", linking to `/contact/` (`links: [{ label: Partner with us, href: /contact/ }]`). Live has it (`node scripts/measure-live/text.mjs /who-we-are/network/` printed `A (https://chesamel.com/contact/): Partner with us` under `H2: Our Partner Brands`). The Preview has none (the same script with `--base=https://chesamel.pages.dev --tag=preview` printed no link after `H2: Our Partner Brands`). #67's handoff says `CardsSection` already draws `links` under the heading on the dark band.
2. **Digital Transformation Partnership** (the dark `intro` Section, lines 20 to 22): replace the two buttons, "Chesamel x Systango" and "Visit Systango", with live's single button, "Learn more", linking to `/systango-partnership/`. Live has `A (https://chesamel.com/systango-partnership/): Learn more` and no other button in that band (text.mjs on live). The Preview shows `A (/systango-partnership/): Chesamel x Systango` and `A (https://www.systango.com/): Visit Systango` (text.mjs on the Preview).

Then update `docs/changes-from-live.md`: remove the "Partner with us" row (line 154, "Status unclear: needs a Content Writer ticket").

## Settled decisions

- Content (every word and link) matches live exactly (ADR-0015, as settled on #39). Copy the labels and destinations as live prints them.
- Only these two button sets change. No other wording on the page changes.

## Live measurements

- `node scripts/measure-live/text.mjs /who-we-are/network/` on live: `A (https://chesamel.com/systango-partnership/): Learn more` (line 70), `H2: Our Partner Brands` then `A (https://chesamel.com/contact/): Partner with us` (lines 120 and 121).

## Acceptance criteria

- [ ] Our Network's Our Partner Brands Section shows a "Partner with us" link to `/contact/`
- [ ] The Digital Transformation Partnership band shows exactly one button, "Learn more", linking to `/systango-partnership/`, and no "Chesamel x Systango" or "Visit Systango"
- [ ] The "Partner with us" row is gone from `docs/changes-from-live.md`

## Out of scope

- The links inside the paragraphs ("we deliver solutions" and "Systango"). The Developer's ticket that follows this one does those.
- Anything else: list it under `## Follow-ups`.
