---
date: 2026-12-08
ticket: 953
cost: one refused Read call and two extra pages, a few minutes
followUp: none
---

## What happened

The run's `.site-agent/context.md` was 750 lines (53,477 tokens, as the Read tool reported), over the Read tool's 25,000-token cap, so it couldn't be read in one call as the run's prompt asks ("Read .site-agent/context.md in full"). A page of 460 lines from line 299 was refused too (29,081 tokens). Most of it is `docs/agents/handoff.md` (which this ticket makes longer again) and the parent #19's old handoffs and comments. The same as `2026-12-08-952-context-file-over-read-cap.md`, `2026-12-08-921-context-file-over-read-cap.md` and `2026-12-07-718-context-file-over-read-cap.md`.

## Workaround

Read in pages of 230 lines or fewer (lines 1 to 298, 299 to 528, 529 to 750).
