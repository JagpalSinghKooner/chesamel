---
date: 2026-12-06
ticket: 497
cost: three refused commands and a few minutes reading a minified library file whole
followUp: none
---

## What happened

Reading how `@data-slot/dialog` and `@data-slot/core` (in `node_modules`) block clicks outside the search panel, `cat … | grep …`, `grep … && grep …` and a lone `grep -o` with a long pattern on the minified `dist/index.js` were refused as "requires approval", so the run couldn't search a one-line library file for a word.

## Workaround

Read the whole minified file with the Read tool instead, and probed live's header with a throwaway Playwright spec (deleted before committing) run through `npx playwright test`.
