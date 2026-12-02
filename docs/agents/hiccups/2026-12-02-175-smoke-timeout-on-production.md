---
date: 2026-12-02
ticket: 175
cost: caught before merge; as first written, the check would have rolled back a healthy production
followUp: none, fixed in #175's pull request
---

## What happened

Run locally against production (`BASE_URL=https://chesamel.pages.dev npx playwright test tests/smoke.spec.ts`), 11 of 33 pages failed with "Test timeout of 30000ms exceeded" in `page.goto`, waiting for `load`. None had a bad status or a console error: production loads its hero video and every image, each taking about 4.7 seconds on that line, and a standalone load of `/` fired `load` after 9 seconds. CI's smoke run never sees this, since it loads a local build.

## Workaround

With `--timeout=60000 --workers=1` 4 of 33 still timed out: the Our Team page's photos are 0.5 to 2.3 MB PNGs, and this Mac's line measured about 1.5 MB/s, so `load` took over a minute. The production check now runs its own `tests/production.spec.ts`: the same checks, but it waits for `domcontentloaded` and gives `load` up to 30 seconds without failing on it, one browser at a time, and failures are retried once before any rollback. The page weight itself is a separate question for the Project Manager.
