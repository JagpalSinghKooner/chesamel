---
date: 2026-12-06
ticket: 532
cost: one build and test round, a few minutes
followUp: none
---

## What happened

The ticket's source gave live's text as "20px/20px (14.44px phones)", measured at 1440px and 390px only. Measuring at 768px and 1024px showed live's text scaling with the screen (16.8px and 18.4px), so I first built a fluid token for it. Then I found register row #85 (type keeps live's phone size up to 1023px and takes the wide size from 1024px), which that token broke.

## Workaround

I dropped the token and used the phone and wide classes, as #85 settled. Before copying a size that grows between 390px and 1024px, check #85's row in `docs/changes-from-live.md`.
