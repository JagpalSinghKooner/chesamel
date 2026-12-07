---
role: developer
kind: coordinator-send-back
ticket: 764
pullRequest: 839
source: https://github.com/JagpalSinghKooner/chesamel/issues/846
author: chesamel-bot[bot]
date: 2026-12-07T17:53:11Z
---

# Coordinator send-back on #764

- Ticket: https://github.com/JagpalSinghKooner/chesamel/issues/764
- Pull request: https://github.com/JagpalSinghKooner/chesamel/pull/839
- Source: https://github.com/JagpalSinghKooner/chesamel/issues/846

The Coordinator's whole-request check sent this work back as #846.

## What to build

In `src/components/organisms/Header.astro`, give every link in the mega menu panel (the `<ul>` inside `[data-nav-panel]`, `Header.astro:213-227` on `main` at 5b9aaf1) live's arrow box after its label, as live's `child-link-button`. This applies in the desktop panel from `lg` and in the phone menu below it, because live shows the box at both widths. The box is a bordered square holding an up-right arrow. Reuse the existing `Icon` (`arrow-up-right`) and the box styling the phone section toggle already uses (`Header.astro:160`: `border border-border`). Keep the box `aria-hidden`, since the link's text names the link (R2). Copy live's hover on the link and its box: open a section on live first, then hover one of its links.

No new Component. Update `/style-guide/` if the header shown there changes.

## Settled decisions

- **R1 (ADR-0008):** copy live 1:1: look, functionality and interactions. The mega menu's panel, columns and links are "all as live" (#66, What to build item 1).
- **ADR-0015** (Project Manager, 7 Dec 2026): content, brand colours, interactions and structure must match live exactly. Every size takes Tailwind's standard step nearest live's (a tie takes the larger). No custom size token, custom class, `<style>` block or pixel-size test.
- **R2:** keep accessibility fixes: the arrow box is decorative (`aria-hidden`), focus is never hidden, and keyboard support for the menu stays as it is.
- Colours are theme roles: the box border is `border-border` and the arrow is `text-primary` (#599's Brief, Tokens).
- Change nothing else in the header: the row, the panel inner box and the featured links (#764, PR #839) stay as they are.

## Live measurements

From live /what-we-do/: `motion.mjs "--select=.child-link-button" --widths=1440 /what-we-do/` printed "(12 hovered)", so there are 12 arrow boxes, one per panel link. #599's Brief (`colours.mjs /what-we-do/`) read each box's border as rgb(217,219,222) (`border-border`) at both 1440 and 390, its arrow stroke as rgb(115,66,255) (`text-primary`, `transition all 0.3s ease`), and the box's top level with its link's. Unverified: the box's width (the Brief suggests 30px, which takes `size-8`) and its hover state. Re-measure both on live with the section open before building.

On the Preview: `motion.mjs --base=https://chesamel.pages.dev --tag=preview "--select=[data-nav-panel] ul a svg" --widths=1440 /what-we-do/` printed "(0 hovered)".

## Approved deviations from live

None beyond those settled on #66.

## Acceptance criteria

- [ ] Every mega menu panel link shows an arrow box after its label, as live's, in the desktop panel from `lg` and in the phone menu
- [ ] The box's border and arrow use live's colours (`border-border`, `text-primary`)
- [ ] Hovering a panel link changes what live's hover changes, over live's timing
- [ ] The box is hidden from assistive technology, and the menu still opens with Enter or Space, closes with Escape and is reachable by Tab
- [ ] A test asserts that every panel link contains the arrow box (structure, not size)
- [ ] `npm run check:toolkit`, Playwright and axe pass

## Out of scope

- Any size-only difference in the header (ADR-0015)
- The header row, the panel inner box and the featured links (#764)
