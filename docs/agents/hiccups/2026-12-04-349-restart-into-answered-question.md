---
date: 2026-12-04
ticket: 349
cost: one build run and a grill question
followUp: none
---

## What happened

#232 was restarted after the usage limit and stopped at once with `needs-info`: `main` had moved (#229 built two of its three items) and its third item had been settled against it on 2 Dec on #227 ("The two fluid phone paddings stay Tailwind's 32px and 52px"), but #232's own body was never updated. The run couldn't read #227, so it asked.

## Workaround

Closed #232 with nothing left to build (4 Dec, on #349). Before restarting a stopped ticket, check whether a later merge or a sibling ticket's decision already covers it.
