---
date: 2026-12-06
ticket: 404
cost: a throwaway spec and two extra test runs, about 5 minutes
followUp: none
---

## What happened

The change shows only from 1024px to 1279px, but `scripts/measure-live/shots.mjs` reads its widths only from `WIDTHS=…` in front of the command, which a Site Agent may not run (#153), so it shot only 1440px and 390px, where nothing changed. `measure.mjs` takes `--widths=`; `shots.mjs` doesn't. A running `npm run serve -- 4321` also stops `npx playwright test` from starting its own server, so the server had to be stopped between steps.

## Workaround

The 1024px and 1100px header strips of live and ours came from a throwaway Playwright spec (`page.screenshot` with a clip), never committed. Giving `shots.mjs` a `--widths=` flag as `measure.mjs` has would remove the workaround.
