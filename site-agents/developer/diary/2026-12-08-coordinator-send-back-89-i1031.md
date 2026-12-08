---
role: developer
kind: coordinator-send-back
ticket: 89
pullRequest: 282
source: https://github.com/JagpalSinghKooner/chesamel/issues/1031
author: chesamel-bot[bot]
date: 2026-12-08T22:00:49Z
---

# Coordinator send-back on #89

- Ticket: https://github.com/JagpalSinghKooner/chesamel/issues/89
- Pull request: https://github.com/JagpalSinghKooner/chesamel/pull/282
- Source: https://github.com/JagpalSinghKooner/chesamel/issues/1031

The Coordinator's whole-request check sent this work back as #1031.

## What to build

Make the homepage's "What's holding your business back?" step slider (`src/components/organisms/home/Approach.astro`) work like live's (item 4 of #70: sliders as live, arrows and dots in look and place; and #70's hover reveals):

1. **Hover reveal.** At rest each step card shows only its tag (`/ change`, `/ innovate`, `/ improve`) and its two-colour heading. On hover its text appears under the heading, and its number box ("01", "02", "03") turns Indigo with a white number, as live does. Keyboard focus shows exactly what hover shows. Measure live's timings and what it does on touch with `scripts/measure-live/motion.mjs` before choosing.
2. **Phone controls.** Below the width where all three steps fit, live's slider shows only its progress track under the cards: no arrow buttons and no "1 / 3" counter. Ours shows both. Copy live's controls, keeping the slider usable by keyboard (R2, #35).

## Settled decisions

- **Every Settled decision on #70 applies here unchanged**, R1 to R5 included. R1: copy live 1:1, look, functionality and interactions.
- Keyboard focus shows whatever hover shows (R2: focus never hidden).
- Kept (R2, approved, #35): sliders work by keyboard, right to left and without JavaScript. Visitors who ask for less motion get no fade-in.
- ADR-0015: sizes take Tailwind's standard step nearest live's. Content, colours, interactions and structure are exact. No custom class, `<style>` block or size token, and no pixel-size test.
- Add a row to `docs/changes-from-live.md` only for an R2 or R3 part you keep (for example, text shown without JavaScript).

## Live measurements

From the Coordinator's check of #70 on 8 Dec 2026:

- `node scripts/measure-live/motion.mjs "--select=.swiper-slide:has(h3)" --shots --widths=1440 /` on live printed `inside <span counter.absolute.top-0>: color rgba(255, 255, 255, 0.2) -> rgb(255, 255, 255)`, `transition all 0.15s cubic-bezier(0.4, 0, 0.2, 1)`. Its rest shot (home-hover-1_1440_0.png) shows only the tag and heading. Its hovered shot (home-hover-1_1440_1.png) shows the text "We get to know your business in depth, so we can plan your unique transformation." and an Indigo number box.
- The same script on the Preview (`--base=https://chesamel.pages.dev --tag=preview "--select=[aria-labelledby=holding-back] article"`) printed no change on hover.
- `node scripts/measure-live/shots.mjs /` at 390: live's band shows a progress track only. The Preview's shows arrow boxes and a "1 / 3" counter.
- Re-measure at 390 and 1440, and on touch, before building.

## Approved deviations from live

- R2: the kept items in Settled decisions.

## Acceptance criteria

- [ ] At rest, each homepage step card shows its tag and heading but not its text, as live
- [ ] Hovering or focusing a step card shows its text and turns its number box Indigo with a white number, as live
- [ ] On touch, the cards behave as live's do (measured and named in the pull request)
- [ ] Below the width where all three steps fit, the slider shows live's progress track and no arrow buttons or counter, and it still works by keyboard
- [ ] Visitors who ask for less motion, or have no JavaScript, can still read every step's text
- [ ] A test checks the hidden-at-rest text, the hover and focus reveal, and the phone controls (no sizes)
- [ ] `npm run check:toolkit`, Playwright and axe pass

## Out of scope

- Any other slider or band
- Sizes alone (ADR-0015)
