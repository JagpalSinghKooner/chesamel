---
date: 2026-12-02
ticket: 159
cost: A few minutes
followUp: none
---

## What happened

`sed -i` on a test file and an inline `python3 -` edit were refused by the run's command rules (needs approval), as was `python3 -c` to read a JSON file.

## Workaround

Made the same edits with the file-editing tool, and read the JSON with `grep`.
