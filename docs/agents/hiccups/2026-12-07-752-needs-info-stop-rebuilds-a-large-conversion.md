---
date: 2026-12-07
ticket: 752
cost: the whole typography conversion (about 30 files) built twice, and one local test run about four times longer than meant
followUp: none
---

## What happened

The first run converted every type token, then hit one unsettled choice (an open role's title overlapping the rings at 390px with `text-5xl`) and stopped with `needs-info`. A `needs-info` stop pushes no branch, so the restart rebuilt the whole conversion from `main`, keeping only what the first run had written into its question comment. On the restart, `npx playwright test` was given short name filters (`home`, `header-`, `slider`), which Playwright reads as regular expressions on the whole path, so they matched about 3,800 tests, most of the suite. In that loaded run, `tests/interactions-parity.spec.ts` "Read more grows the clamped description in place" failed once (the description's top 221.35px from the card's before, 223px after); alone with `--repeat-each=5` it passed 5 of 5.

## Workaround

Rebuilt from the decisions listed in the question comment and the Project Manager's answer. Let the long test run finish rather than start a second one. A filter on the full file name (`tests/home.spec.ts`) keeps a run to the specs it means.
