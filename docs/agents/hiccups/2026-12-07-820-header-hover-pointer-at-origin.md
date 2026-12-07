---
date: 2026-12-07
ticket: 820
cost: a red first CI attempt on #818 (run 47856166410, attempt 1) and a re-run
followUp: none
---

## What happened

`tests/header-mega-menu.spec.ts` › "the homepage header turns white under the pointer…" expected the homepage header's `data-tone` to be `dark` straight after `page.goto('/')`, and failed now and then with `light`. Playwright's pointer starts at the window's top-left corner, which is over the homepage's fixed header: a throwaway spec reading the page 1.5 seconds after load printed `"hover":true` and `"hovered":"HTML>BODY>HEADER"` on all 40 runs (`--repeat-each=40`), and on some of them `"tone":"light"`. Chromium sometimes sends the header a `pointerover` for that pointer while the page loads, and the header's script (`updateTone()` in `src/components/organisms/Header.astro`) then turns it white, as it should for a pointer over it. Before the fix, the test alone failed 2 of 40 (`npx playwright test tests/header-mega-menu.spec.ts -g "homepage header turns white" --repeat-each=40`).

## Workaround

The test now moves the pointer off the header (`page.mouse.move(700, 600)`, as the AA test below it does) before checking the dark look: 120 of 120 passed with `--repeat-each=120`. A test that checks a header's look without the pointer on it should move the pointer away first.
