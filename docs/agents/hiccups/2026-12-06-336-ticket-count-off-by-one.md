---
date: 2026-12-06
ticket: 336
cost: a failed first test run and a second round of measuring live's pages
followUp: a decide item in #336's pull request asks whether to close the one-card gap
---

## What happened

The 4 Dec question on #336 said live's "Programmatic Marketing" was post 98 and the first card on page 17. With 6 cards a page, a first card on page 17 is post 97, so option A's promise ("card 97, the first card on our page 17") was one card off. With the 8 news-only posts gone, the post is our card 96, the last on page 16, because of the duplicate #54 removed. `text.mjs --base=https://chesamel.com "/insights/blog/?pages=N"` for pages 12, 13, 16 and 17 showed pages 1 to 12 match and page 13 on is one card behind. Separately, a background `npm run serve -- 4321` makes `npx playwright test` refuse to start, and `PORT=4322` in front is refused, so the server had to be stopped first.

## Workaround

Built option A as settled, made the new test check what does match (page 12 card for card, page 13's one-card offset, the post last on page 16), and listed the gap as a `decide` follow-up.
