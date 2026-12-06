---
date: 2026-12-06
ticket: 544
cost: one extra measuring pass, a few minutes
followUp: none
---

## What happened

The ticket's source listed live's 43px after a paragraph (before the next paragraph, the label and a Pillar's button) and ours "24px/40px, 32px/40px and 40px/44px". It didn't mention What We Do's button, which follows the list, not a paragraph, and sat 40px then 72px under it. `node scripts/measure-live/measure.mjs /what-we-do/` showed live's button 43px under the last list item too (last li ending at y 580, button at y 623 at 1440px), so it is the same gap. The first `--ours` reading of it (73px at 1440px) looked wrong until I saw our narrower text column wraps "Investment and Impact Audit" to two lines.

## Workaround

I set every gap after the text, the list included, to 43px and listed the column width as a follow-up. A follow-up's source that names gaps "after the text" is worth re-measuring element by element, list and buttons included.
