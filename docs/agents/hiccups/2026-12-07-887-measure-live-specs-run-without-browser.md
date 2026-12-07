---
date: 2026-12-07
ticket: 887
cost: one fix round; pull request #910's Build and test went red on tests the change didn't break
followUp: a follow-up item on pull request #910 (test selection should see a spec that runs a measure-live script as a browser spec)
---

## What happened

Pull request #910 changed only `scripts/measure-live/motion.mjs` and added `tests/measure-live-open-menu.spec.ts`. CI's test selection (`.github/agents/test-selection.ts`, main's copy) read that as engine-only and ran the related measure-live specs in shard 1 with no browser: `usesBrowser()` only looks for a Playwright fixture (`{ page }` and the like), `chromium.launch` or `from 'playwright'` in the spec itself, and these specs start the script with `spawn`/`spawnSync`, which launches Chromium in its own process. Every spec that runs a script failed with `browserType.launch: Executable doesn't exist at /home/runner/.cache/ms-playwright/chromium_headless_shell-1255/...` (10 failing tests in `tests/measure-live-bot-check.spec.ts` and `tests/measure-live-click-chain.spec.ts`, quoted in the fix run's context file). The same 19 tests pass locally with Chromium installed (`npx playwright test tests/measure-live-open-menu.spec.ts tests/measure-live-bot-check.spec.ts tests/measure-live-click-chain.spec.ts` printed `19 passed`).

Any pull request that changes only a `scripts/measure-live/` file hits this.

## Workaround

`tests/measure-live-open-menu.spec.ts` now launches and closes Chromium in its `beforeAll`, which `usesBrowser()` sees (`chromium.launch`), so a selection holding it installs the browser for shard 1. The lasting fix is in `test-selection.ts`: count a spec that runs a `scripts/measure-live/` script (or any script importing `chromium`) as a browser spec.
