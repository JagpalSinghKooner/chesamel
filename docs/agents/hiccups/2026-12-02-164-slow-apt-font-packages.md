---
date: 2026-12-02
ticket: 164
cost: a shard's Chromium install took 382 seconds, pushing Build and test past 10 minutes
followUp: Q5 on #164, answered: cache the browser and its apt packages
---

## What happened

`npx playwright install --with-deps chromium` took 15 to 382 seconds across shards: Ubuntu's Azure mirror served 4 font packages (22 MB) at 43 kB/s. With 3 shards there are three chances a run hits a slow mirror, and the slowest shard sets `Build and test`'s time.

## Workaround

`ci.yml` caches `~/.cache/ms-playwright` and the downloaded `.deb` files, keyed on the Playwright version and runner image; a hit installs with no download.
