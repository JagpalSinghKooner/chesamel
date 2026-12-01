---
date: 2026-12-01
ticket: 120
cost: The pull request went up without screenshots
followUp: none; same as #137's row in docs/agents/hiccups.md (allow `node scripts/measure-live/*.mjs` and `python3 scripts/measure-live/compare.py` in `.github/agents/engine.ts`)
---

## What happened

`node scripts/measure-live/shots.mjs /who-we-are/` was refused by the runner's command rules ("This command requires approval"), though the Content Writer's run rules list the `scripts/measure-live/` scripts and step 8 asks for screenshots of each touched page.

## Workaround

Built the site and checked that `dist/who-we-are/index.html` holds each card's full sentence, and said so under `## Screenshots`.
