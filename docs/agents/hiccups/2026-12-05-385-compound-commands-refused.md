---
date: 2026-12-05
ticket: 385
cost: about eight refused commands and retries, a few minutes
followUp: none
---

## What happened

The runner's command rules refused every compound command with a shell variable, a `for` loop, `$(…)`, `${…}`, a redirect to a file followed by `echo $?`, or a pipe into `awk` or `node -e` ("can't be checked before it runs" or "requires approval"). The screenshot server on port 4321 also stopped `npx playwright test`, which refuses to share the port, and `PORT=4322 npx …` would put a variable in front of the command, which the rules refuse too.

## Workaround

Ran each command on its own with plain arguments (`text.mjs` takes several paths at once), counted words with `wc -w` one file at a time, and stopped the screenshot server before the tests and started it again after.
