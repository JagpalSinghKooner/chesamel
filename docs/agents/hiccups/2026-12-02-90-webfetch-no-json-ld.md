---
date: 2026-12-02
ticket: 90
cost: one look at live wasted; the NewsArticle register row describes our new state without saying whether live matches
followUp: none
---

## What happened

To learn whether live marks News Posts as `NewsArticle`, `WebFetch` on `https://chesamel.com/news/mental-health-in-the-workplace/` was asked for the page's JSON-LD types. It answered that the page holds no JSON-LD: `WebFetch` turns the page into Markdown and drops `<script>` blocks, so it can't see structured data at all. The SEO Specialist's run rules suggest it for exactly this ("a page's structured data, say"), and none of the other allowed scripts (`seo:live`, `inventory`, `text.mjs`) read JSON-LD either.

## Workaround

None needed for #90, whose type was settled by the Project Manager on #71. The register row was kept and rewritten to describe the new state, rather than removed as matching live. For a Deciding chat: give the SEO Specialist a way to read live's JSON-LD (for example a `scripts/measure-live/` script that prints each `application/ld+json` block), and drop the structured-data example from `WebFetch`'s line in the run rules.
