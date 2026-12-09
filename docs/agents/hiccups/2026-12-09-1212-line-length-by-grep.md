---
date: 2026-12-09
ticket: 1212
cost: 8 tool calls, a few minutes
followUp: Fixed in #1212's pull request (the build's csp-hashes line now prints the CSP line's length)
---

## What happened

To say how much room the built CSP line has left, the run needed its length, but the build's own `csp-hashes:` line prints only the number of hashes, and the run's command rules allow no `wc`, `awk` or `node -e`.

## Workaround

Bisected with `grep -c -E "^.{N,}" dist/_headers` (1600 matched, 1650 didn't, then down to 1623 matched and 1624 didn't), so the line is 1,623 characters.
