---
date: 2026-12-04
ticket: 308
cost: one more question to the Project Manager after the build
followUp: fixed in #308 (the Project Manager allowed changing the three assertions, 4 Dec 2026)
---

## What happened

#308's Settled decisions switch status.yml's `auto-merge-off` job to `chesamel-bot`'s App token (`environment: agents`), but three existing tests pin the old shape: `tests/site-agents-auto-merge-off.spec.ts` ("runs main's script with github.token and Pull requests write" expects `contents: read`, `pull-requests: write`, no environment and `${{ github.token }}`; "the status job is unchanged" forbids any `permission-pull-requests:` line in the file) and `tests/site-agents-status.spec.ts` ("posts as chesamel-bot from main only, with Issues write and nothing else" forbids the same line anywhere in status.yml). The window may not edit an existing test.

## Workaround

Built the change with a new spec (`tests/site-agents-auto-merge-off-ticket.spec.ts`) that pins the new shape, including that the status job's own token still writes Issues only, and asked the Project Manager, who allowed changing only those three assertions (recorded in #308's Settled decisions). Before settling a workflow change, search `tests/` for assertions on that file's whole text.
