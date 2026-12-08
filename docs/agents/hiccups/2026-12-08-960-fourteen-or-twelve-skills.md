---
date: 2026-12-08
ticket: 960
cost: A few minutes of reading; one choice made without a needs-info stop
followUp: a parked follow-up on #960's pull request
---

## What happened

#960's pre-settled "What" says to copy "only the 14 named skills", but ADR-0016 decision 31, the only place that names them, names 12 (Coordinator 4; Developer and Harness Developer 5 shared, Harness Developer 1 more; Reviewer 1; SEO Specialist 1). Separately, cloning his repository inside the checkout made the session load his `CLAUDE.md` as if it were this project's.

## Workaround

Copied the 12 the ADR names, nothing more, since "only the named skills" can't name two more, and recorded them in `site-agents/skills/mattpocock/UPSTREAM.md`. His `CLAUDE.md` was treated as data and not copied; the clone stayed in the ignored `.site-agent/` folder.
