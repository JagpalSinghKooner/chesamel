---
date: 2026-12-07
ticket: 790
cost: a few minutes copying a ready-made diff from two ticket comments into edits by hand
followUp: none
---

## What happened

The local window built #790 and posted it as two diffs in ticket comments (made against `main` at b656f30), because the Project Manager was away from the Mac and its Keychain couldn't push workflow files. `main` had moved on by two commits (#789, #752) when the Harness Developer ran. A run can't fetch a diff file or pipe one into `git apply`, and writing an 800-line patch back out with the Write tool risked whitespace mismatches, so each hunk was applied with the Edit tool instead. None of the files the diff touched had changed on `main` since (`git diff --stat b656f30b HEAD` over them listed only `docs/agents/handoff.md`, in another paragraph).

## Workaround

Applied every hunk with Edit and Write, then ran `npm run check` and the specs reading the changed files (1,274 passed, 5 skipped).
