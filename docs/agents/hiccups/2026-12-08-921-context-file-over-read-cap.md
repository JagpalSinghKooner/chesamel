---
date: 2026-12-08
ticket: 921
cost: three extra Read calls, a few minutes
followUp: none
---

## What happened

The run's `.site-agent/context.md` was 855 lines (about 56,000 tokens), over the Read tool's 25,000-token cap, so it couldn't be read in one call as the run's prompt asks ("Read .site-agent/context.md in full"). Pages of 320 and 220 lines from line 227 were refused too (30,255 and 26,451 tokens), because the handoff doc's paragraphs are long. Much of the size is the parent #18's comments and old handoffs. The same as `2026-12-07-718-context-file-over-read-cap.md`.

## Workaround

A Grep of the file's headings found the ticket's own section (line 473), then the ticket and its parent were read in one page from there.
