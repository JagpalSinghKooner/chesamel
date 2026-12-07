---
date: 2026-12-07
ticket: 659
cost: one failed test run, a few minutes
followUp: none
---

## What happened

This run (Harness Developer on #659) again had no Glob or Grep tool, the problem the ticket fixes, so every search went through one plain `grep` in Bash.

Adding a `SETTINGS:` line with an inline `# #659: …` comment to `review.yml`'s Run summary step made `tests/site-agents-required-steps.spec.ts` ("review.yml runs main's run-summary step as the Reviewer…") fail: it reads a fixed number of characters from `- name: Run summary`, so a long new line pushed `run: node .github/agents/run-summary-step.ts` past the cut.

## Workaround

Dropped the inline comment, so the `SETTINGS:` line is short and the step still fits; the reason lives in `.github/agents/run-summary-step.ts`'s header instead.
