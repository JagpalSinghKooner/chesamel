---
date: 2026-12-05
ticket: 336
cost: one needs-info stop; the cause of #336's paging gap was hidden by a wrong register row
followUp: "#437"
---

## What happened

Register row 66 of `docs/changes-from-live.md` says live has no `/insights/news/` page, but `https://chesamel.com/insights/news/` answers 200 with an h1 "News" (checked 5 Dec). Eight posts live files only under `news/` were on our Blog listing, putting its paging one page off live's.

## Workaround

The Project Manager chose to take those posts off `/insights/blog/` (#336) and opened #437 to build the News listing and correct row 66.
