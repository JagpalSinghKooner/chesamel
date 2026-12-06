---
date: 2026-12-06
ticket: 425
cost: two refused commands, a minute
followUp: none
---

## What happened

Two chained commands were refused before they ran: `npm ci` followed by `measure.mjs` in one subshell ("This command can't be checked before it runs"), then `npm ci` with its output sent to a log file and `tail` ("requires approval"). Each command alone is allowed.

## Workaround

Ran `npm ci`, then `node scripts/measure-live/measure.mjs /who-we-are/`, as separate commands with no redirection.
