---
date: 2026-12-04
ticket: 349
cost: one duplicate build run (#317, stopped by the usage limit) and a grill question
followUp: "#354"
---

## What happened

Two pull requests listed the same follow-up under #66, and #230's after-merge step opened it twice: #271 (from #86's Design Brief, 3 Dec 18:26 UTC) and #317 (from #87's pull request #275, 3 Dec 21:10 UTC), both "Header logo at live's size (160×46, 120×35 on phones)". Both started; both hit the usage limit. `.github/agents/follow-ups.ts` has no duplicate check.

## Workaround

The Project Manager closed #317 as #271's duplicate (4 Dec, on #349). #354 adds the check.
