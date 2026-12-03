---
date: 2026-12-02
ticket: 218
cost: one wasted Playwright run (a few seconds)
followUp: none
---

## What happened

Passing a list of spec files to `npx playwright test` through an unquoted shell variable (`$F`) ran no tests ("No tests found"): this Mac's shell is zsh, which doesn't split an unquoted variable into words the way bash does, so Playwright got one argument holding every path.

## Workaround

Used zsh's `${=F}` to split it. Writing the paths out, or a `bash -c` wrapper, works too.
