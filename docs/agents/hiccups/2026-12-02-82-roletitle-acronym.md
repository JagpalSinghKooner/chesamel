---
date: 2026-12-02
ticket: 82
cost: caught while writing the test; would have let two SEO Specialist fix runs start for one pull request
followUp: none, fixed in #82 (`roleTitle` in `.github/agents/engine.ts`)
---

## What happened

`roleTitle` capitalised each word of a Role's name, so `seo-specialist` became "Seo Specialist". The workflow's `run-name` reads "SEO Specialist: fix #<n>", and `dispatch.ts` finds a fix run already going by matching `${roleTitle(role)}: fix #<n>`. The two never matched, so the de-duplication from #80 would have been silently off for this Role, and review comments would have said "The Seo Specialist".

## Workaround

`roleTitle` now keeps `SEO` in capitals, and `tests/site-agents-seo-specialist.spec.ts` checks the run name is built from `roleTitle`. A new Role whose name holds an acronym needs it in `ACRONYMS`.
