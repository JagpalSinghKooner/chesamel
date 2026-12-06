---
date: 2026-12-06
ticket: 470
cost: One needs-info stop and a restart
followUp: none
---

## What happened

The ticket asked for `/insights/news/`'s SEO title, description and share image before the page exists, but `tests/seo.spec.ts` loads every path in `src/data/page-seo.json` and expects a 200, and the ticket also said not to change existing tests. Its ordering (SEO Specialist before the Developer) made the two clash.

## Workaround

Asked on the ticket; the answer (option A) kept only the address in this pull request and moved the SEO values to a follow-up after the page is built. For a Deciding chat or the Coordinator: an SEO data ticket for a page that isn't built yet goes after the page ticket, not before it.
