---
date: 2026-12-02
ticket: 92
cost: a few minutes and two refused commands; nothing was changed by them
followUp: none
---

## What happened

Two chained shell commands were refused whole: one with `| sort`, and one that ran `git checkout -b` and then appended the bios with `printf … >> <file>`. The refusal stopped every part of the chain, including the `git checkout -b`, so the branch wasn't made until it was run on its own.

## Workaround

Ran each command alone, and edited the content files with the file editor instead of shell redirection. Worth knowing for the next run: keep `git` commands out of chains with redirection or pipes, and check `git branch --show-current` after a refusal.
