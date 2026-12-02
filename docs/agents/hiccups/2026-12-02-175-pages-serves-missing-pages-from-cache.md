---
date: 2026-12-02
ticket: 175
cost: two wasted rehearsal attempts and about 30 minutes
followUp: none; the rehearsal uses a deliberately broken commit instead
---

## What happened

To rehearse the rollback, production (`chesamel.pages.dev`) was pointed at old deploys (25 Nov `afd2ed60`, then 21 Nov `8c61ead3`) whose builds lack most pages. The production check still passed all 33 pages: for a path missing from the current deploy, Cloudflare Pages answered 200 from its edge cache of the earlier deploy (`cf-cache-status: HIT`, `cache-control: public, s-maxage=604800`), while the same path with a cache-busting query answered 404. Pages present in the deploy switched at once (`max-age=0, must-revalidate`).

## Workaround

The rehearsal breaks a page that exists instead: a temporary commit logs a console error only on `chesamel.pages.dev`, then is reverted. Worth knowing: a deploy that *removes* pages can't be caught by the production check on the pages.dev alias for up to a week.
