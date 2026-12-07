---
date: 2026-12-07
ticket: 792
cost: two fix rounds spent, needs-human, about an hour
followUp: none
---

## What happened

#792's shard step set an environment variable named `SITE` (whether the touched tests need the site). Astro reads `SITE` as the site's own URL, and `src/lib/share-image.ts` calls `new URL(path, import.meta.env.SITE)`, so in full mode the empty value failed every build with `Invalid URL` and the web server never started. Both fix rounds read it as a test failure and didn't find the cause.

## Workaround

The local window renamed it `NEEDS_SITE` and added a test that the step never sets `SITE`.
