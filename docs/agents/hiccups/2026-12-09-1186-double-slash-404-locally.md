---
date: 2026-12-09
ticket: 1186
cost: one failed local test run, a few minutes
followUp: none
---

## What happened

The new test opened `//insights/blog/?a_services=…` on the local server (`npm run serve`), which answers that address with the 404 page, so the listing's redirect script never ran and the test couldn't show the fix.

## Workaround

The test serves the listing's own HTML at the `//` address with Playwright's `page.route`, as a host that folds the slashes would. Without the fix the page then leaves the site (`chrome-error://chromewebdata/`); with it, it lands on `/insights/blog/?pillar=…`.
