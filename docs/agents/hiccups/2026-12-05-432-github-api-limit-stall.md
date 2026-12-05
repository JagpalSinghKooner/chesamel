---
date: 2026-12-05
ticket: 432
cost: about 8 hours with no agent work (02:10 to 10:30 UTC), 3 failed Developer runs, one ticket stuck holding a slot for 19 hours
followUp: "#432"
---

## What happened

At 01:44 UTC GitHub refused chesamel-bot's calls with `API rate limit exceeded for installation ID 187281890` (5,000 an hour). Developer runs fix #383, build #404 and build #407 failed, and nothing ran again until about 10:30. The Status issue workflow ran 513 times between 22:00 and 08:00 UTC, each full run making about 60 to 70 calls even when nothing changed. Nothing in the harness waits out a rate-limit refusal, and #407's Report job died on the same limit, so the ticket kept `in-progress` with no `needs-human` and held a dispatcher slot.

## Workaround

Removed `in-progress` from #407 by hand on 5 Dec so the dispatcher could start it again; #383 and #404 were restarted from `needs-human`. The fix is #432 (Measure #433, Cut #434, Survive #435).
