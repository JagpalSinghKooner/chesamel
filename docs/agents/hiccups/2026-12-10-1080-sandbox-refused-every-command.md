---
date: 2026-12-10
ticket: 1080
cost: One whole build run (13 turns) and a needs-human stop before this restart
followUp: none
---

## What happened

The first build run on #1080 (https://github.com/JagpalSinghKooner/chesamel/actions/runs/48486626191) could run no shell command at all: `git status`, `npm run check` and a plain `grep` each failed before starting with `apply-seccomp: write /proc/self/setgroups (nested userns is capability-restricted; caller must provide CAP_SYS_ADMIN): Permission denied`, quoted in the ticket's comment of 10 Dec 06:24. It stopped with `needs-human`.

## Workaround

None in that run. On the restart, `git status` ran at once and every command after it did too, so the cause was gone by then. Unverified: whether it was that one runner or every builder run since #1162's sandbox.

## And a smaller one

A builder's allow list comes from `main`, so this run couldn't try the new script on the real logo (`node scripts/shrink-svg-image.mjs public/images/partners/british-american-business.svg --width=206` asked for approval). The script's own spec runs it end to end on a sample SVG instead.
