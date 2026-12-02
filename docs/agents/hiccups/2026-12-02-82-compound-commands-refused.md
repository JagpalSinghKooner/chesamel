---
date: 2026-12-02
ticket: 90
cost: two refused commands in a run that later ended with nothing pushed
followUp: the run rules could say one command per call, and to read files with Read or Grep, not `python3` or long pipelines
---

## What happened

[SEO Specialist: build #90](https://github.com/JagpalSinghKooner/chesamel/actions/runs/46898544202) ran two commands that were refused: `ls … | grep …; ls …; python3 - <<'E' …` and `sed -n …; grep -o … | cut … | sort | uniq -c | sort -rn | head`. Each chained several commands, and some of them (`python3`, `sed`, `grep`, `sort`, `uniq`, `head`, `cut`) aren't on the Role's allowed list, so the whole call was refused.

## Workaround

None needed in that run: it found the facts another way. Reading files with the Read, Glob and Grep tools, one command per call, avoids it.
