---
date: 2026-12-08
ticket: 1037
cost: two refused Read calls and a Grep of headings, a few minutes
followUp: fixed in #1037 (the ticket first, the handoff guide out of the builders' file, numbered parts over the cap)
---

## What happened

This run's own `.site-agent/context.md` was 627 lines (52,484 tokens, as the Read tool reported; 141,546 bytes), over the Read tool's 25,000-token cap, so the first Read showed lines 1 to 253 only and a Read of the next 380 lines was refused too (38,094 tokens). It is the cause this ticket fixes: `docs/agents/handoff.md` alone is 98,389 bytes, and the ticket sat last.

## Workaround

A Grep of the file's headings found the ticket's section (line 545), which was read first, then the rest in smaller pages.
