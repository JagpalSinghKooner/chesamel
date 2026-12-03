---
date: 2026-12-02
ticket: 171
cost: one failed commit command
followUp: none
---

## What happened

A local window kept the bot's identity in a shell variable (`B='-c user.name=… -c user.email=…'`) and ran `git $B commit`. zsh doesn't split an unquoted variable into words, so git got one argument and printed "unknown option: -c user.name=chesamel-bot[bot] -c user.email=…".

## Workaround

Exported `GIT_AUTHOR_NAME`, `GIT_AUTHOR_EMAIL`, `GIT_COMMITTER_NAME` and `GIT_COMMITTER_EMAIL` instead, then committed.
