---
date: 2026-12-03
ticket: 253
cost: one redesign of item 1 and item 3 while building, about 10 minutes
followUp: none
---

## What happened

The first build of #253 broke 7 tests in `tests/site-agents-follow-ups.spec.ts`, which a batch window may not change: its in-memory GitHub throws on any `GET /issues?…` listing (the new orphan search), and one test pins the exact line `import { reviewFollowUps } from './follow-ups-github.ts';` in `review-context.ts` (checked with `BASE_URL=http://localhost:1 npx playwright test tests/site-agents-follow-ups.spec.ts`: 7 failed, 30 passed).

## Workaround

The orphan search treats a failed listing as a missed safety net (it logs a warning and opens as before #253), and `readOnly` lives in a new `.github/agents/read-only-client.ts` imported on its own line. The same run then passed 37 of 37.
