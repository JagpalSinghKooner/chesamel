---
date: 2026-12-02
ticket: 221
cost: a few minutes working out which instruction stood
followUp: none (named in #221's pull request handoff)
---

## What happened

#221's last comment (22:09 UTC, "Answer from the Project Manager") asks for an auto-update of every behind-`main` `agent-pr` pull request after each merge, and the dispatcher's 403 restart fix in the same ticket. The ticket body, edited later (22:35 UTC), settles the opposite: "No dispatcher change on merge (no `rebase` sweep of behind-`main` pull requests)", and lists neither the 403 fix nor an auto-update in What to build.

## Workaround

Built only what the later Settled decisions say: the once-per-head guard on a red URL parity and the fix-round merge of `main`. The 403 restart bug (`DELETE /issues/<pr>/labels/needs-human` refused in dispatch.ts's `restart`) is left for its own ticket.
