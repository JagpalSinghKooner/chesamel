---
role: developer
kind: coordinator-send-back
ticket: 67
pullRequest: 240
source: https://github.com/JagpalSinghKooner/chesamel/issues/1033
author: chesamel-bot[bot]
date: 2026-12-08T22:01:22Z
---

# Coordinator send-back on #67

- Ticket: https://github.com/JagpalSinghKooner/chesamel/issues/67
- Pull request: https://github.com/JagpalSinghKooner/chesamel/pull/240
- Source: https://github.com/JagpalSinghKooner/chesamel/issues/1033

The Coordinator's whole-request check sent this work back as #1033.

## What to build

On Our Network (`/who-we-are/network/`), live links words inside two paragraphs. Ours shows the words with no links:

- In "We have a wide array of Global Clients", the words "we deliver solutions" (in "By partnering closely with our clients, we deliver solutions that inspire them…") link to `/what-we-do/`. Live: `text.mjs /who-we-are/network/` printed `link: "we deliver solutions" -> https://chesamel.com/what-we-do/`.
- In "Digital Transformation Partnership", the word "Systango" (in "Together with Systango, we deliver…") links to `https://www.systango.com/`. Live: `link: "Systango" -> https://www.systango.com/`.

The Preview's text.mjs (`--base=https://chesamel.pages.dev --tag=preview`) printed both paragraphs with no `link:` line. No page's `intro` paragraphs carry links today: a grep for Markdown links in the paragraphs under `src/content/pages` found none. So the `intro` Section needs a way to render a link inside a paragraph, built with Tailwind's own utility classes only (ADR-0015 decision 8), with link styling and hover as live's, and a visible keyboard focus. Then add the two links in `src/content/pages/who-we-are/network.md`.

## Settled decisions

- Content (every word and link) matches live exactly (ADR-0015, as settled on #39). Keep the paragraph wording unchanged, and make only those words links.
- Sizes take Tailwind's standard step nearest live's. Tests check content and behaviour, never pixels (ADR-0015).

## Live measurements

Measure the link's colour, underline and hover on live with `scripts/measure-live/motion.mjs` before styling it.

## Acceptance criteria

- [ ] On `/who-we-are/network/`, "we deliver solutions" links to `/what-we-do/` and "Systango" in the dark band's paragraph links to `https://www.systango.com/`
- [ ] The paragraphs' words are unchanged, and the links' colours and hover match live's
- [ ] Every other page's `intro` Sections render as before
- [ ] A test asserts both links and their destinations

## Out of scope

- Buttons on this page (the Content Writer's ticket before this one).
- Anything else: list it under `## Follow-ups`.
