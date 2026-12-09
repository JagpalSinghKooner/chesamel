---
date: 2026-12-09
ticket: 1102
cost: one failed local test run, a few minutes; on GitHub, an unknown number of production check runs that never reached the superseded decision
followUp: Fixed in #1102's pull request
---

## What happened

Running `production-check.yml`'s "Wait for main's Cloudflare Pages deploy" step for real (bash, a stand-in `gh`) showed it dying with "unexpected EOF while looking for matching `''" whenever the loop ended without a green check: the line `why="${why:-Cloudflare Pages wasn't green …}"` holds an apostrophe inside `${…:-…}`, which bash reads as an opening quote. So the step failed on a syntax error before `production-superseded.ts` ran (#292), and a deploy that ended other than success, or never went green, was red even when `main` had moved past it. The earlier specs only read the step as text, so they passed.

## Workaround

A plain `if` sets `why`, with the apostrophe inside an ordinary double-quoted string. `tests/site-agents-pages-skipped.spec.ts` runs the step's own shell, so a syntax error in it fails a test.
