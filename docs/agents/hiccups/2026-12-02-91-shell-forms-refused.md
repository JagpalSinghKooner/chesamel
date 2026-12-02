---
date: 2026-12-02
ticket: 91
cost: three refused commands, a few minutes
followUp: none
---

## What happened

The runner's command rules refused a `for` loop with `IFS=… read`, a `python3 -` heredoc that edited `docs/changes-from-live.md`, and an `ls … || npm ci` chain in front of `npm run check`, as needing approval.

## Workaround

Read the files with the reader, made every edit with the editor tool, and ran each allowed command on its own.
