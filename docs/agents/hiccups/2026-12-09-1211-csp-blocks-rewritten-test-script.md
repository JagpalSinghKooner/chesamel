---
date: 2026-12-09
ticket: 1211
cost: a second red CI run (Build and test shard 3 and URL parity on Preview) and fix round 2
followUp: Fixed in #1211's pull request
---

## What happened

Fix round 1 added `'wasm-unsafe-eval'` to `script-src`, but `tests/url-parity/preview-noindex.spec.ts` still expected `script-src 'self' 'sha256-`, so `URL parity on Preview` went red; that spec runs only against a deployed Preview, so the local run skipped it. In the same run `tests/reveal-slow-page.spec.ts` failed with "window.runReveal is not a function": it rewrites the page's inline reveal script to hold it back, the rewritten script's hash no longer matches the enforcing policy, and the browser blocked it. Neither spec was in the local run, since neither names the CSP.

## Workaround

The Preview spec's pattern now expects `'wasm-unsafe-eval'` before the hashes. The slow-reveal test sets Playwright's `bypassCSP`, since it tests the reveal, not the policy. A test that rewrites an inline script must bypass the policy, or its script is blocked.
