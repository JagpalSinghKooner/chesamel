---
date: 2026-12-07
ticket: 707
cost: one wasted text.mjs run, about a minute
followUp: none
---

## What happened

To read live's alt text on older Blog Post cards, `node scripts/measure-live/text.mjs /insights/blog/page/20/` was run. It printed the same six newest cards as `/insights/blog/` (the "AI Adoption in Marketing Closing the Say-Do Gap" image first, lines 84 to 112 of its output), because live's Blog listing pages by script, not by address, so the address loads page 1.

## Workaround

Read the older cards from `node scripts/measure-live/text.mjs /insights/news/` instead, whose first page holds posts from 2024 and 2025 with live's empty alts. Live's News listing takes `?pages=<n>` for a later page (`tests/news-listing.spec.ts`, from text.mjs on `/insights/news/?pages=2`); Unverified: whether the Blog listing takes the same, which this run didn't need.
