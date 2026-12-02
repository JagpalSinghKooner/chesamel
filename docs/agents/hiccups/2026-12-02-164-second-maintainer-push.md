---
date: 2026-12-02
ticket: 164
cost: a second Keychain prompt for the Project Manager
followUp: none
---

## What happened

The window was asked to batch every workflow change into one `chesamel-maintainer` push, but the first CI run on the pull request showed the shards unbalanced (see `2026-12-02-164-shard-slices-uneven.md`), and the fix changed `ci.yml` again, so a second maintainer push was needed.

## Workaround

Warned in the chat before the second Keychain prompt. A workflow change whose speed is the point can't be judged before its first run, so measure on the pull request before calling the workflow done.
