---
date: 2026-12-05
ticket: 433
cost: chesamel-bot had no calls left for at least the 25 minutes before its 21:45 UTC reset; a local window had to wait to post on GitHub
followUp: "#432"
---

## What happened

The same evening #432 was written, chesamel-bot spent its 5,000 calls an hour again: `gh api rate_limit` read 30 left at 21:21 UTC and 0 left at about 21:35, resetting at 21:45. Same cause as `2026-12-05-432-github-api-limit-stall.md`: nothing cuts the calls yet. It was found while building #433, whose new API budget step read the 0 on its first real run.

## Workaround

The #433 window worked from local files and posted on GitHub only after the reset. The fix is still #432 (Cut #434, Survive #435); #433's job summaries and status issue line now show each hour's allowance.
