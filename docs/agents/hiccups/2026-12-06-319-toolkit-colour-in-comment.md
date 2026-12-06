---
date: 2026-12-06
ticket: 319
cost: one fix round; `Build and test` red on 40eb435
followUp: "none: run npm run check:toolkit before every push, as the run rules already ask"
---

## What happened

`npm run check:toolkit` (the Toolkit rules) failed `Build and test` on pull request #477 with `src/components/organisms/SiteSearch.astro:23: colour-function`. The match was in a code comment, not in a class: the comment quoted live's measured value as an `rgba(…)` colour. The check reads comments as well as code, so a measured colour written into a Component's comment fails it the same as one in its styles.

## Workaround

The comment names the theme role (`control-on-light`) instead of the colour value. Measured values belong in the pull request's measurement table, not in a Component's comments.
