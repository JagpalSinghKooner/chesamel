---
date: 2026-12-02
ticket: 163
cost: three refused commands, a few minutes
followUp: none
---

## What happened

The runner's command rules refused allowed commands written in shell forms: `npx playwright test …` after `(ls node_modules || npm ci)`, `ls dist/_astro/ | grep …`, and a `git checkout -b` chained with a Python heredoc ("brace with quote character").

## Workaround

Ran each command on its own, without pipes, `||` or heredocs, and made the edits with the file editor.
