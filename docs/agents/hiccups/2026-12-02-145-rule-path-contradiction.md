---
date: 2026-12-02
ticket: 145
cost: three build runs that ended without a pull request or a question, each a needs-human stop and a restart
followUp: "#156 (Role runs say why they stopped)"
---

## What happened

An earlier answer on the ticket asked the Developer to make the existing test in `tests/section-layouts.spec.ts` deterministic, while the Developer's Role says never to change an existing file under `tests/**`. Runs ended with no pull request and no question.

## Workaround

The Project Manager's answer withdrew that point: the fix is in the page, and the new check lives in a new file, `tests/reveal-focus.spec.ts`.
