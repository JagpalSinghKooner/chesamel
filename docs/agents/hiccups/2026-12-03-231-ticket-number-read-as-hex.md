---
date: 2026-12-03
ticket: 231
cost: one failed `npm run check:toolkit` run, a few minutes
followUp: none
---

## What happened

`npm run check:toolkit` reported four `hex` violations for code comments and a style-guide label that named the ticket as `#231`: three digits after `#` read as a hex colour (`#231`), so a ticket number with only the digits 0 to 9 and three, four, six or eight of them can't be written in `src/`.

## Workaround

Dropped the ticket number from those comments and the label; the pull request and the register carry it instead.
