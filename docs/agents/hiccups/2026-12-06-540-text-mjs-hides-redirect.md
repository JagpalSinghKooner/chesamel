---
date: 2026-12-06
ticket: 540
cost: an 8-minute inventory run, plus one refused command
followUp: none
---

## What happened

The SEO Specialist's Required step for a redirect taken from live is `node scripts/measure-live/text.mjs <paths>`. `node scripts/measure-live/text.mjs /news/ /category/news/` wrote each file headed with the address asked for (`# https://chesamel.com/news/`), not the address the browser landed on. So its output can't show where a live redirect goes. Only `npm run inventory` records that (`"expect": "redirect", "to": …`), and it reads the whole site in about 8 minutes.

Before that, running the inventory in the background with its output sent to a log file (`git checkout -b … && (npm run inventory > /tmp/inv.log 2>&1; echo EXIT $? >> /tmp/inv.log)`) was refused ("This command can't be checked before it runs").

## Workaround

Ran `text.mjs` as Required, then `npm run inventory` in the foreground. It added exactly the two redirects, `/news/` and `/category/news/` to `/insights/news/`, and nothing else.
