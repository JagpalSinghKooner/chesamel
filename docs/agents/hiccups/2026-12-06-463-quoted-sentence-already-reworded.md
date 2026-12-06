---
date: 2026-12-06
ticket: 463
cost: a few minutes reconciling the ticket with AGENTS.md
followUp: none
---

## What happened

#463 asked to reword `AGENTS.md`'s sentence saying the Decider "never builds, loops, merges or queues". That sentence was no longer on `main`: ADR-0013's amendment had already rewritten it as "It settles tickets as the **Decider** and never loops; until the Harness Developer (#630) merges it also builds gate tickets…" (`grep -n -i "decider" AGENTS.md` printed only that line). The acceptance criterion also asks that the Decider "never builds", while the same paragraph says the one window builds gate tickets until #630 merges.

## Workaround

Edited the sentence now on `main`, keeping its "until #630 merges it also builds gate tickets" clause, and made "never builds, loops or merges" describe the Decider, not the window, as `docs/agents/local-windows.md` splits "Settling (Decider)" from "Building, until #630 merges". A ticket quoting a line from a shared prose doc goes stale when another pull request rewords it first; quoting the file and paragraph instead would survive.
