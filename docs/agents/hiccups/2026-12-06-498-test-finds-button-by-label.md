---
date: 2026-12-06
ticket: 498
cost: one needs-info stop and a restart
followUp: none
---

## What happened

Copying live's "Talk to Chesamel" into What We Do's hero button broke `tests/button-sizes.spec.ts`, which found that button by its old label (`/^Let.s chat/i`): the first match became the filled "Let's Chat" further down, so the bordered-button values failed at 1440px and 390px. The test is outside the Content Writer's scope, so the first run stopped to ask. Like #137's row in `docs/agents/hiccups.md`, a test pinned to a label turned a wording ticket into a scope question.

## Workaround

The answer on the ticket allowed changing that one line to `/^Talk to Chesamel/`, so the test measures the same hero button.
