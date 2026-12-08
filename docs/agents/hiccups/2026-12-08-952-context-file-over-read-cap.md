---
date: 2026-12-08
ticket: 952
cost: two refused Read calls and three extra pages, a few minutes
followUp: none
---

## What happened

The run's `.site-agent/context.md` was 748 lines (52,575 tokens, as the Read tool reported), over the Read tool's 25,000-token cap, so it couldn't be read in one call as the run's prompt asks ("Read .site-agent/context.md in full"). A page of 270 lines from line 212 was refused too (30,561 tokens), because the handoff doc's paragraphs are long. Much of the size is `docs/agents/handoff.md` and the parent #19's old handoffs. The same as `2026-12-08-921-context-file-over-read-cap.md` and `2026-12-07-718-context-file-over-read-cap.md`.

## Workaround

A Grep of the file's headings found the ticket's own section (line 477), then the rest was read in pages of 150 lines or fewer.
