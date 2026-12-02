---
date: 2026-12-02
ticket: 85
cost: several refused commands and about 60 single-line edits made one by one
followUp: none
---

## What happened

The run's command rules refused `sed -i`, `python3 -`, `node -e`, a redirect into `/tmp`, and `grep` patterns with a backtick or a trailing `$`. Renaming the Band spacing steps across about 30 files had to be done as one edit per line, and checking how `cn` merges a class could not be tried in a one-line script.

## Workaround

File edits through the editor, one at a time; `cn`'s behaviour checked in a new Playwright test instead of a one-off script.
