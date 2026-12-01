---
date: 2026-12-01
ticket: 153
cost: none yet; found before it cost a run, but every Reviewer and Coordinator check so far ran without measuring the Preview
followUp: fixed in #153
---

## What happened

While fixing the Developer's refused screenshot command, the Reviewer's and the Coordinator's Preview rules turned out to have the same bug: they allowed `BASE=<preview> TAG=preview node …`, and Claude Code's allow rules never match past an unknown variable assignment in front of a command. Neither Role could ever have measured the Preview; nothing noticed, because both only "spot-check".

## Workaround

None needed: #153 moves every Role to `--base=… --tag=…` flags, and a new test checks each command a run's rules print against that Role's allow rules.
