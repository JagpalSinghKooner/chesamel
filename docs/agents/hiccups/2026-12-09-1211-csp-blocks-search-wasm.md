---
date: 2026-12-09
ticket: 1211
cost: one red Build and test run (10 search tests in shards 1 and 2) and a fix round
followUp: Fixed in #1211's pull request
---

## What happened

The per-page CSP test only loads each page in `tests/pages.ts`, so it never opened site search. With the policy enforcing, Pagefind's WebAssembly failed to compile ("'unsafe-eval' is not an allowed source of script"), and every test in `tests/search.spec.ts` failed in CI. The report-only policy from #1178 would have reported it only when someone searched.

## Workaround

Added `'wasm-unsafe-eval'` to `script-src` in `public/_headers` (WebAssembly only, no JavaScript eval), and a test in `tests/security-headers.spec.ts` that runs a site search and expects results and no violation. A script that runs only after a click is not covered by loading a page; the HubSpot follow-up on the same pull request is the same gap.
