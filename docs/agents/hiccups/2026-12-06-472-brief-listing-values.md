---
date: 2026-12-06
ticket: 472
cost: An extra measuring pass on our own /insights/blog/ to see whether the differences were this page's
followUp: none
---

## What happened

#471's Design Brief said every value on live's News listing was already a token on our `/insights/blog/` and that its hero measured identical. Measuring our build said otherwise: `measure.mjs --ours /insights/blog/` printed the hero text at 24px/32px (live 20px/30px) and card titles at 20px/25px (live 22px/26.4px, `text-xl` in `cardTitleSemibold`, not the `--text-card-title` token the Brief named), and our listing has no "Ready to get started?" band under it. Live's own `/insights/blog/` shows the same values as live's News, so the differences belong to the shared listing, not to the new page.

## Workaround

Built the page as a copy of `/insights/blog/`, as the Brief asked, and sent the shared listing's differences to #336 as a follow-up. For a Designer: compare a "same as ours" claim with `measure.mjs --ours` before writing it.
