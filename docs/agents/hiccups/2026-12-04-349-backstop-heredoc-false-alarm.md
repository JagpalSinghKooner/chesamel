---
date: 2026-12-04
ticket: 349
cost: two finished pull requests held by needs-human (#343, #363), a restart and a fix round
followUp: "#360"
---

## What happened

#340 (run 47415033632) and #357 (run 47421720494) stopped with "a Required step couldn't run (#171): The measurement table", though `measure.mjs` had run. Each Developer later tried to edit `docs/changes-from-live.md` with a `python3 - <<'EOF'` heredoc, which was refused (only `python3 scripts/measure-live/compare.py` is allowed). The heredoc's text quoted `node scripts/measure-live/measure.mjs …`, and `runsCommand()` in `.github/agents/required-steps.ts` finds a Required command's key anywhere in the string, so the refusal counted against the measurement step. While #340 waited, #342 merged a change to the same register row, so #343 also conflicted with `main`.

## Workaround

The Project Manager restarted #340 (its fix round merges `main`) and took `needs-human` off #363 only, to merge by hand once `Agent review` passed. #360 fixes the matcher and adds a "no python heredoc edits" run-rules line.
