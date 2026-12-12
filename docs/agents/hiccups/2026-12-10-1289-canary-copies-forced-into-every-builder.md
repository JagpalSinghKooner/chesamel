---
date: 2026-12-10
ticket: 1289
cost: about 20 minutes, and three builder workflows changed that the ticket names only as #1291's
followUp: "#1291"
---

## What happened

The ticket asks for a canary mode in `role-developer.yml`, but `tests/site-agents-content-writer.spec.ts`, `site-agents-seo-specialist.spec.ts` and `site-agents-harness-developer.spec.ts` each require their workflow's body to equal the Developer's, line for line, so the canary mode couldn't go into the Developer's workflow alone. The first full run of the engine specs also failed seven tests that pin today's strings (`--max-turns 300`, the review job's `if`, 42 App-token jobs, the builders' three modes).

## Workaround

The same canary mode went into all four builder workflows. Each copy's canary job takes its Role from the workflow's file name, so it records `Canary (<role>)` with no new Role line. Kind `canary` still starts only the Developer's and the Reviewer's. The pinned strings in those specs were updated to the canary's.
