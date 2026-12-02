---
date: 2026-12-02
ticket: 26
cost: nine Diary entries deleted by hand before the first Consolidation run
followUp: none
---

## What happened

The `diaries` branch held #128's six test entries and three needs-info answers written before #160 (two on #145, one on #137). None is Feedback, and Consolidation has no way to tell them apart from the files alone, so the first run would have built Lessons from them.

## Workaround

The Project Manager chose to delete them first (Q96 on #26), so Consolidation carries no skip-list: #26's window deleted each through the contents API as `chesamel-bot`, with `[CF-Pages-Skip]`. #81's window had already deleted the #150 answer. A future test ticket should be cleaned off `diaries` the same way once its test is done.
