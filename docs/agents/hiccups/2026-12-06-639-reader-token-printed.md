---
date: 2026-12-06
ticket: 639
cost: one read-only token revoked
followUp: none
---

## What happened

Checking that `chesamel-reader` works, the local window ran `node scripts/bot-token.mjs --reader 2>&1 >/dev/null`, meaning to show only the stderr notice. The redirect order sent stdout to the terminal, so one freshly minted read-only installation token was printed into the session's log.

## Workaround

Revoked it straight away with `DELETE /installation/token` (HTTP 204). It was read-only and would have expired within the hour anyway. To show only a script's stderr, write `2>&1 >/dev/null` only when stdout is the thing to hide, or capture the token into a variable (`T=$(…)`) and print its length, never the value.

Also seen: GitHub's `GET /apps/<slug>` without sign-in returns nothing for a private App (`chesamel-ops`, `chesamel-reader`); the id for `2026-12-06-630-app-settings-sudo.md` came from an authenticated call. A new App's id shows on its settings page straight after creation.
