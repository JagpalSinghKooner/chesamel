---
date: 2026-12-06
ticket: 483
cost: four refused commands, rewritten by hand
followUp: none
---

## What happened

Reading `measure.mjs` output for several widths, a `for w in 390 640 …; do grep … $w.txt; done` loop was refused twice ("A variable in this command can't be checked before it runs"), and `grep -rhoE … node_modules/tailwindcss/dist` (to see which theme namespace `basis-*` reads) was refused as needing approval. `cd … && git …` was also refused as a directory change before a version-control command. The same loop refusal is logged on #482 (`2026-12-06-482-shell-loops-refused.md`).

## Workaround

Listed the files by name in one `grep`, used `git -C <dir>`, and found the `basis-*` namespace from the repo's own `basis-slide-peek` / `--container-slide-peek` instead of Tailwind's source.
