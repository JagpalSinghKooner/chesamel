---
date: 2026-12-07
ticket: 706
cost: about 30 minutes of probing why the same build read "1 / 1" in one script and "1 / 2" in another
followUp: none
---

## What happened

`text.mjs --ours /` and `motion.mjs --ours` read the homepage Latest Insights counter as a hidden "1 / 1" at 1440px, but `shots.mjs --ours /` showed "1 / 2" with the controls. The difference was the screenshot itself: Playwright's full-page capture resizes the page, so Embla measured again (`reInit`). Embla clears the row's transform before it measures, but `shots.mjs` runs with `reducedMotion: 'reduce'`, and `global.css`'s reduced-motion rule gives every element `transition-duration: 0.01ms !important`. With the default `transition-property: all`, clearing the transform started a transition, so during the measure the row was still transformed. That made it the slides' offset parent: the slides measured from 0 and the row from -24px, so Embla read a 24px start gap and found a second position. A probe spec printed the row's `getAnimations()` as one `CSSTransition` and its computed transform as `matrix(1, 0, 0, 1, 0, 0)` just after the inline transform was cleared.

## Workaround

The Slider's row now has `transition-none`, so nothing can animate its transform. A reduced-motion screenshot of any page with a Slider taken before this fix may show controls that real first loads hide.
