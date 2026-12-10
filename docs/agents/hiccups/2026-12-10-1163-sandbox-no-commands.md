---
date: 2026-12-10
ticket: 1163
cost: one build run stopped with needs-human before any work, and a restart
followUp: Fixed in #1228 (the model sandbox from #1162 undone, commit 681b4cd on main)
---

## What happened

The first build run of #1163 couldn't run any Bash command: each failed before it started with `apply-seccomp: write /proc/self/setgroups (nested userns is capability-restricted; caller must provide CAP_SYS_ADMIN): Permission denied` (quoted in chesamel-bot's comment of 2026-12-10T05:41:26Z on #1163), the sandbox added by #1162 being unable to start on GitHub's runners.

## Workaround

None in the run: it stopped with `needs-human`. #1228 took the sandbox out; this run's commands (`git`, `npm run check`, `npx playwright test`) all ran.
