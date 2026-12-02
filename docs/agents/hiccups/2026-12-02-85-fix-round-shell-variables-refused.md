---
date: 2026-12-02
ticket: 85
cost: three refused commands and a few minutes in fix round 1
followUp: none
---

## What happened

In fix round 1, a command with a shell variable (`$?`, `$f` in a loop) was refused ("a variable in this command can't be checked before it runs"), and so was a `python3 -` heredoc that edited several files at once. Separately, the Playwright run refused to start while the screenshot server (`npm run serve -- 4321`) held port 4321, and `PORT=4322` in front of a command isn't allowed.

## Workaround

Wrote each command without variables, made the edits with the edit tool, and took the screenshots before stopping the server and running the tests.
