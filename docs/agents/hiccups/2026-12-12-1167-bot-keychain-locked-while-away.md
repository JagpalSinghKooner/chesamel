---
date: 2026-12-12
ticket: 1167
cost: #1167's finished branch waited about an hour to be pushed, until the Project Manager was back at the laptop
followUp: none
---

## What happened

A local window built #1167 while the Project Manager was away. `node scripts/bot-token.mjs` hung on the `chesamel-bot` keychain's password prompt (the keychain locks itself after 30 minutes idle, #1169) and was stopped after 60 seconds. Pushing from the Project Manager's own login would have skipped the Policy check on a security change, so the window waited.

## Workaround

Wrap the mint in a time limit (`perl -e 'alarm 60; exec @ARGV' node scripts/bot-token.mjs`; macOS has no `timeout`) so a locked keychain fails fast instead of hanging. Before the Project Manager leaves, push anything that needs `chesamel-bot` while the keychain is open.
