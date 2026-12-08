---
date: 2026-12-08
ticket: 923
cost: about 13 MB of `npm run check` output to search through, a few minutes
followUp: none
---

## What happened

Running a Playwright spec before `npm run check` left `playwright-report/` in the checkout, and `astro check` then diagnosed its bundled `trace/sw.bundle.js`, printing 13.1 MB of output (`npm run check`'s output was saved to a file because it was too large to show). It still ended "0 errors, 0 warnings", so nothing failed.

## Workaround

Grepped the saved output for its `Result` lines (`- 0 errors`, `- 0 warnings`, `- 186 hints`) instead of reading it.
