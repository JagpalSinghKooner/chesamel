---
date: 2026-12-04
ticket: 381
cost: a few minutes; the screenshots can't show the widths the ticket changes
followUp: none
---

## What happened

Ticket 381 changes the header only from 1024px to 1279px, but `scripts/measure-live/shots.mjs` takes its widths only from the `WIDTHS` environment variable (its default is 1440 and 390), and a Site Agent can't set it: a command with `WIDTHS=…` in front isn't matched by the allow rules, as with `BASE=…`. `measure.mjs` takes `--widths=`, `shots.mjs` doesn't. So the side-by-sides show 1440px and 390px only, where the change is invisible at 390px and the same as before at 1440px.

Also, the screenshot server left running on port 4321 (`npm run serve -- 4321`) stops `npx playwright test` from starting its own server ("Port 4321 is taken … run with `PORT=4322`"), and `PORT=4322` in front of the command is the same refused shape. Stopping the server first works.

## Workaround

Ran `shots.mjs` at its default widths for the Required step, and gave the 1024px to 1279px evidence from `measure.mjs --widths=…` (live and `--ours`) in the measurement table and from a new test. A `--widths=` option on `shots.mjs`, as `measure.mjs` has, would let a pull request show the widths it changes.
