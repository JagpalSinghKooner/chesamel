---
date: 2026-12-06
ticket: 630
cost: one blocked page, a detour to find the App id
followUp: none
---

## What happened

Setting up #630's one-time step, the local window needed `chesamel-maintainer`'s App id for the `CHESAMEL_MAINTAINER_APP_ID` secret in the `agents` environment. `github.com/settings/apps` asked for sudo confirmation (a passkey or password), which the window can't enter, so the App's settings page couldn't be read.

## Workaround

Read the id from the login Keychain (the `chesamel-maintainer-app-id` item `scripts/bot-token.mjs --maintainer` uses), and confirmed it against GitHub's public `GET /apps/chesamel-maintainer`, which needs no sign-in and returns the App's `id`. Use those two sources next time; the settings page isn't needed.
