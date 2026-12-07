---
date: 2026-12-07
ticket: 903
cost: about 30 minutes of repeat runs and diagnostics
followUp: none (Fixed in #903's pull request)
---

## What happened

Main's full suite went red after #895 on `tests/our-work.spec.ts`'s "works right to left" Case Study slider test, though #895 changed nothing it uses (`git show --stat c04ee38`: `IntroSection.astro`, a spec and the register). The test passed on its own and 15 of 15 times at `--repeat-each=15` with 2 workers, so it looked fine. Under load (`--repeat-each=40 --workers=4`) it failed in about half the runs: after Next, the second card's viewport ratio stayed at 0.12 or 0.67, never 0.9.

A diagnostic spec (not committed) showed the slider itself was right every time: Embla's direction `rtl`, location -384, the second card at x 20 to 404. What moved was the page. The band is 879px tall in the test's 400 by 800 window, and it was still sliding in from its reveal when Next was clicked, so Playwright's click scrolled the page first (scrollY 2210 to 2532 or 2285 at 800px, 2010 to 2778 at 1200px), leaving the card cut off at the top. With reduced motion alone, at 800px, it failed every run, since the band's bottom sat at 804px.

## Workaround

The test now emulates reduced motion and uses a 400 by 1200 window, so the whole band fits and stands still and the click never scrolls. Its checks are unchanged. 80 of 80 passed at `--repeat-each=80 --workers=4`.
