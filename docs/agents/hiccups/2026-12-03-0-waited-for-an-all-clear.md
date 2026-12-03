---
date: 2026-12-03
ticket: 0
cost: about 1.5 hours with #238 and #243 approved and clean but unmerged, and #171 waiting behind them
followUp: none; windows that hold a merge for a rehearsal watch the production-red issue and main's production check themselves
---

## What happened

On the night of 2 Dec, three local windows ran overnight work side by side. The #216 to #219 window ran a rollback rehearsal that opened production-red #244, and said it would message the others when the hold lifted. #244 closed at 23:10 and production went green, but the message never came. The #174 window held #238 (approved since about 23:00) waiting for it, and the #191 window held #243 behind #238 by agreement, until about 00:55.

## Workaround

The #191 window asked; the #174 window merged #238 at once, and #243 followed. The state was on GitHub all along (no open `production-red` issue, a green production check on `main`'s head, a passing `Policy check`): a window waiting on a rehearsal should read that, not wait for a peer's message.
