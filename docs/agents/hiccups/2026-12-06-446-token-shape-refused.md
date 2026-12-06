---
date: 2026-12-06
ticket: 446
cost: every local window's bot writes stopped for about 15 minutes after PR #571 merged
followUp: none
---

## What happened

PR #571 (#446) made `scripts/bot-token.mjs` print a token only when it matched `^[A-Za-z0-9_]{20,}$`. GitHub's installation tokens are now `ghs_` plus about 390 characters including `.` and `-` (seen 6 Dec 2026), so after the merge every mint exited 1 with "GitHub answered without a token" and no local window could post or push as `chesamel-bot`. The tests had used a short made-up token (`ghs_0123…`), so nothing caught it; the old tokens had been short and plain.

## Workaround

The check now allows `.` and `-` (still no whitespace, at least 20 characters), with a test of the long shape. Lesson: a format check on a credential needs a test with a real one's shape, and a script that gates every window should be tried for real (`node scripts/bot-token.mjs | wc -c`) before merging.
