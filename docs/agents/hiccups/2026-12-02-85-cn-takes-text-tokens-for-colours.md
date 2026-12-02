---
date: 2026-12-02
ticket: 85
cost: about 10 minutes reading cn's docs, and a config change in src/lib/utils.ts
followUp: none
---

## What happened

`cn` (Fulldev's class merger, a tailwind-merge copy) treats any `text-<name>` it doesn't know as a text colour. A new type token such as `text-quote` passed to a Fulldev Component beside `text-inverse` would have dropped one of them without an error. Tailwind itself reads the token fine, so only a look at the page would have shown it.

## Workaround

`src/lib/utils.ts` now builds `cn` with `createCn`, listing the theme's type sizes (`src/lib/type-sizes.ts`), and `tests/theme-parity.spec.ts` checks that list matches the `--text-*` tokens in `global.css`. A new type token must be added to both.
