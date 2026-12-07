---
date: 2026-12-07
ticket: 718
cost: four extra Read calls, a few minutes
followUp: none
---

## What happened

The run's `.site-agent/context.md` was 978 lines (about 58,000 tokens), over the Read tool's 25,000-token cap, so it couldn't be read in one call as the run's prompt asks ("Read .site-agent/context.md in full"). A 250-line page was refused too (26,286 tokens), because the handoff doc's paragraphs are long. Most of the size is the parent #70's old handoffs and its 54 closed sub-issues.

## Workaround

Read it in pages of 150 to 250 lines, with a Grep of its headings to find the ticket's own section (line 498).
