---
date: 2026-12-07
ticket: 626
cost: one extra live run and a change to what the sampler records
followUp: "#533"
---

## What happened

The ticket expected live's call to action line on `/careers/` to be typed letter by letter, from "/" to "Connect with us.". The first `--text` run, which sampled only the line's text, showed it was never typed. `node scripts/measure-live/motion.mjs --select=h1 "--text=.seoworks-call-to-action p" /careers/` printed `"Connect with us."` from the first sample with `text changed 0 times in all`, and `itself::after: left 1200ms x1; itself::after: width 1200ms x1`. The "/" is the line's `::before`, and a `::after` cover in the band's colour slides off the text.

## Workaround

The sampler also records each sample's `::before` and `::after` content, opacity, left, width, background and transform, and the element's class, so it can time the cover. Its output at 1440 and 390 is in the pull request for #533's Brief.
