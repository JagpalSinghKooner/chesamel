---
date: 2026-12-05
ticket: 411
cost: about five refused or wasted commands, a few minutes
followUp: none
---

## What happened

The same as `2026-12-05-385-compound-commands-refused.md`: the screenshot server on port 4321 stopped `npx playwright test` ("Port 4321 is taken … run with `PORT=4322`"), and `PORT=4322 npx playwright test …` was refused because of the variable in front. A `grep` on the source and a `grep -o` on the built HTML, chained with `;`, were refused too ("requires approval"), and so was a single `grep -o` on `dist/…/index.html`.

Also, `node scripts/measure-live/measure.mjs --ours /careers/account-director/` listed only the first two list items of the description's first list and nothing after them in that block (141 lines in all), so it couldn't show ours' gap under the list; live's output listed every item.

## Workaround

Stopped the screenshot server before the tests and started it again after, ran each `grep` on its own, read the Markdown source instead of the built HTML, and measured ours' gap with a new Playwright test (`tests/open-role-list-paragraph.spec.ts`) instead of `measure.mjs`.
