---
date: 2026-12-01
ticket: 120
cost: A few minutes; the wording could not be re-checked on live from this run
followUp: fixed in #153 (`scripts/measure-live/text.mjs` reads live's full text and alt text)
---

## What happened

`WebFetch` on `https://chesamel.com/who-we-are/` returned only the page title: the page text was cut off before the Our Approach Section, so the cards' wording couldn't be read on live.

## Workaround

Used the ticket's table, which quotes live's wording as checked on chesamel.com/who-we-are/ on 1 Dec 2026 (a Settled decision). The words in the file already matched it; only the quoting changed.
