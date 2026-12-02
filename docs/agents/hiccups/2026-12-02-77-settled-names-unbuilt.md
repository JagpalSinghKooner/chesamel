---
date: 2026-12-02
ticket: 77
cost: one needs-info stop at the start (Q115 to Q117), answered in the window within minutes
followUp: "#175 adds the Production section (noted on #175)"
---

## What happened

#77's Settled decisions said the body shows a Production section written by `productionSection()` in `.github/agents/production-rules.ts`, "added by #175's pull request". #175 isn't built (it waits on #170), so the function didn't exist. The ticket also asked for each wait's length and for a re-run with nothing changed to leave the body as it was, which clash once the length is a relative age.

## Workaround

Asked before building. The Project Manager chose: ship without Production and leave a marked place for #175 (Q115), and show "waiting since" times with "last updated" being when the body last changed (Q116). For a Deciding chat: a settled decision that names code from an unbuilt ticket should also say which ticket wires it in.
