---
date: 2026-12-04
ticket: 359
cost: one merge conflict and two refused commands, a few minutes
followUp: none
---

## What happened

In fix round 1, merging `main` into `359-open-role-description-spacing` conflicted in `docs/changes-from-live.md`: #358 (merged as #380) had rewritten the same open role's description row that #359 edits, so the two versions of one long table row clashed. Resolving it with `python3 -` and with `sed -i` was refused as needing approval (`python3` and `sed -i` aren't on the run's list), as #358's hiccup `2026-12-04-358-compound-commands-refused.md` also found.

## Workaround

Resolved the conflict with the Edit tool: kept #358's row and put #359's sentences in place of its old spacing sentence, with tickets #342, #358, #359 and a status naming both tickets' follow-ups.
