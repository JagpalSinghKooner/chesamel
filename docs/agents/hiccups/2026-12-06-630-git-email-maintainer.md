---
date: 2026-12-06
ticket: 630
cost: five commits rewritten before the push
followUp: none
---

## What happened

The main checkout's `.git/config` had `user.name` `chesamel-bot[bot]` but `user.email` `362847854+chesamel-maintainer[bot]@users.noreply.github.com` (`git config --show-origin --get-all user.email`). The build subagent's five commits for #630 carried chesamel-maintainer's email under chesamel-bot's name. AGENTS.md says to commit as `chesamel-bot[bot]`. Unverified: which earlier window set it, probably one pushing workflow files with `--maintainer`.

## Workaround

Rewrote the unpushed commits with `git rebase origin/main --exec 'git commit --amend --no-edit --reset-author'` under chesamel-bot's identity, and set `.git/config`'s `user.email` back to `362847753+chesamel-bot[bot]@users.noreply.github.com`. Signing in as the maintainer for a push needs no change to the commit identity.
