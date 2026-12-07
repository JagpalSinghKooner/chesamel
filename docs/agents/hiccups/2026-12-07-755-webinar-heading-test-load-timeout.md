---
date: 2026-12-07
ticket: 755
cost: one local re-run
followUp: none
---

## What happened

In a local run of 782 Markdown-body tests on the #755 branch, `tests/headings.spec.ts` › "/webinars/sovereign-ai-building-technology-in-a-fragmented-world-web-summit-qatar-2026/ has one h1 and no skipped heading levels" failed once: `page.goto` timed out waiting for `load`. That page's body embeds a YouTube video (`<iframe … loading="lazy">`). Re-run alone with `--repeat-each 3`, it passed 3 of 3 (6 tests, with its sibling). The iframe's attributes are unchanged by #755 (it only gains Tailwind classes for its width and 16:9 shape), so this looks like a slow third-party load rather than the change.

## Workaround

Re-run the test. If it fails again in CI, a test that only reads a page's headings could wait for `domcontentloaded` instead of `load`.
