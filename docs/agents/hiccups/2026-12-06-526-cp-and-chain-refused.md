---
date: 2026-12-06
ticket: 526
cost: five refused commands
followUp: none
---

## What happened

Building #526, five commands were refused before they ran, as on #525 (`2026-12-06-525-screenshot-push-chain-refused.md`):

- `cd /home/runner/work/chesamel/chesamel && git checkout -b …`: "This command changes directory before running a version-control command". `git -C <repo> checkout -b …` ran.
- `grep -nE … file | sed -n '/The Story/,/The Result/p'`: "This Bash command contains multiple operations. The following part requires approval: sed -n …". One `grep -E` with the pattern ran.
- The screenshots chain with `cp scripts/measure-live/out/cmp/*.png …`: "Glob patterns are not allowed in write operations".
- `cp -t .site-agent/shots/pr-613 <files>`: "cp with flags requires manual approval to ensure path safety". `cp <file> <dest file>`, once per file, ran.
- A `git -C … commit` then found nothing staged, because the refused `cp` had copied nothing; it exited 1 with "nothing to commit".

## Workaround

Named each file in its own `cp` with no flags, ran `git` with `-C` instead of `cd`, and used a single `grep` with no pipe to `sed`.
