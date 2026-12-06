---
date: 2026-12-05
ticket: 319
cost: about 20 minutes; four throwaway Playwright probes against live to read values the measuring scripts don't print
followUp: "none yet: motion.mjs could print each changed value's end state in a click chain"
---

## What happened

#318's Brief left several header values Unverified because `motion.mjs`'s click chain names the transitions that ran but not the values they end on (the phone section's arrow box colours, the search panel's state after a click on the header). `motion.mjs --click` also can't hover an element inside a menu the chain opened, and `colours.mjs` reads the page with the phone menu closed. Building #319 needed those end values. Two shell forms were also refused on the way: `WIDTHS=390 node scripts/measure-live/motion.mjs …` (an env prefix, as `docs/agents/handoff.md` warns) and `--widths=390`, which `motion.mjs` doesn't take.

The probes showed the Brief's "arrow box and label recolour over 0.3s" was the arrow box's hover, not its open state: opened and closed read the same (transparent, border rgb(217 219 222), Indigo arrow).

## Workaround

A spec in `tests/` (never committed) that loads `https://chesamel.com/what-we-do/`, opens, hovers and clicks with Playwright, and logs `getComputedStyle` values, run with `npx playwright test <spec>`. It needs port 4321 free, since the config starts its own server.
