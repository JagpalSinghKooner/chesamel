---
date: 2026-12-10
ticket: 1226
cost: one whole build run and a needs-human stop before any work
followUp: Fixed in #1228 (the same cause as 2026-12-10-1163-sandbox-no-commands.md)
---

## What happened

The first build run of #1226 couldn't run a single Bash command: each one stopped with `apply-seccomp: write /proc/self/setgroups (nested userns is capability-restricted; caller must provide CAP_SYS_ADMIN): Permission denied` (quoted in the run's own comment on the ticket), so it stopped with `needs-human` before creating the branch.

## Workaround

None in that run. The restarted run's shell worked (`git status` printed the clean `main` checkout), so the ticket was built from the latest `main`.
