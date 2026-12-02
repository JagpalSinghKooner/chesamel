---
date: 2026-12-02
ticket: 145
cost: two extra full local test runs to tell it apart from 4 workers
followUp: listed in the pull request for its own ticket
---

## What happened

`tests/every-blog-post.spec.ts` sometimes fails axe's `scrollable-region-focusable` on a Blog Post (a different post each time): the client-logo marquee's viewport is `overflow-x-auto` until its script sets `data-active`, and the test runs axe after `domcontentloaded`, sometimes before that script runs. It failed at 2 workers as well as at 4, so 4 workers don't cause it.

## Workaround

Left as it is (out of #145's scope, and an existing test file); listed in the pull request.
