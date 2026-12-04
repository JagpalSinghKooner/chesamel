---
date: 2026-12-04
ticket: 322
cost: a 45-minute background loop minted a chesamel-bot App token over and over instead of checking two pull requests once a minute
followUp: none
---

## What happened

A local window waited for CI on #353 and #355 with a shell loop written as `while [ now < end ]; do export GH_TOKEN=$(node scripts/bot-token.mjs); done; …checks…; sleep 60; done`. The first `done` closed the loop after the token line, so the body was only the token mint. It ran back to back for the full 45 minutes, and the checks ran once at the end. The result was right, but it hammered the App token endpoint and the Keychain for no reason.

## Workaround

Write wait loops with the whole body inside one `do … done` and mint the token once before the loop (it lasts an hour). Read a loop back before starting it in the background.
