---
date: 2026-12-07
ticket: 562
cost: one failed test run and a rebuild, about 5 minutes; plus a throwaway Playwright read for boxes measure.mjs doesn't print
followUp: none
---

## What happened

The first build of Our Team's intro row named the text's width token `--container-intro-text`. Tailwind's `basis-intro-text` then read the older spacing token of the same name, `--spacing-intro-text` (5vw, #483), not the container one: the built CSS had `lg\:basis-intro-text{flex-basis:var(--spacing-intro-text)}`. The text came out 119px wide beside the heading, and `tests/team-intro-row.spec.ts` failed at 1024, 1248 and 1300px. Tailwind looks a `basis-*` name up in the spacing tokens before the container ones, so a container token sharing a name with a spacing token is silently shadowed.

Separately, `measure.mjs` prints no box for a paragraph or a flex item's `flex` value, so live's row (`flex: 0 1 48%` and `0 1 47%`, `flex-wrap: wrap`, the text's height) was read with a throwaway Playwright spec against chesamel.com, deleted before the commit.

## Workaround

Renamed the tokens `--container-intro-row-title` and `--container-intro-row-text`, which no spacing token shares, and checked the built CSS with `grep` before running the tests again.
