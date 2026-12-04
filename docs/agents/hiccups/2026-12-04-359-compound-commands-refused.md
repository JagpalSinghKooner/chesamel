---
date: 2026-12-04
ticket: 359
cost: four refused commands and a few minutes, no stop
followUp: none
---

## What happened

Four shell commands were refused as "requires approval" although each part is an allowed tool: a `sed -n` print and a `sed -i` edit chained after `cd` with `;`, a `python3 -` heredoc editing `docs/changes-from-live.md`, a `ls … | tail` chained with `&& grep`, and a `$(ls …)` variable ("can't be checked before it runs"). The run's rules list editing files, `git`, `npm` and the measure scripts, so the refusals are expected for `sed -i` and `python3`, but `sed -n`, `tail` and `grep` reads were refused only because they were chained.

## Workaround

Read the files with the Read tool, edited them with Edit, and ran each command on its own (`cd … && <one command>`). No Required step was affected.
