---
date: 2026-12-07
ticket: 764
cost: about fifteen minutes
followUp: none
---

## What happened

The ticket says to build "live's mega menu link arrow boxes, panel inner and header row gutter from 1024px, from #599's Brief", but #599's Brief isn't in the run's context: #599 is closed and blocks no open ticket, so its handoff was posted on no ticket the context step reads, and the parent section lists #599 only by title. "Link arrow boxes" and "panel inner" were left to read from live.

## Workaround

Measured live with `node scripts/measure-live/measure.mjs --widths=1440,1024 /what-we-do/` (and 1248, 1280, 1366) and `motion.mjs --widths=1024 "--select=.all-menu-items > li"`: the panel's inner (`child-menu-inner.alignwide`) sits in the same box as the header's row (`navigation-inner.alignwide`), and each featured link's label and arrow are one line (`box 184x49`) where ours wrapped "View Industries" (`box 192x66`). Built those. A follow-up opened from a Brief could copy the Brief's item text into its body, or the context step could include the source ticket's last `chesamel-bot` handoff.
