---
date: 2026-12-07
ticket: 757
cost: a few minutes and three refused commands
followUp: none
---

## What happened

The ticket touched 86 spec files (about 6,000 lines), so the edits were split across parallel editing helpers. A headless run ends with its turn, but `sleep 240` and `sleep 60` were refused while waiting for them ("Blocked: standalone sleep"), so the run had to stay busy until they finished.

## Workaround

Ran the Playwright specs already edited (74 tests, then 92) as the wait. That was useful work too, since every touched spec had to pass anyway.
