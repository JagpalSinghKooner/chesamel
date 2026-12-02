---
date: 2026-12-02
ticket: 85
cost: a third counted failure and needs-human on #208, a failed restart, and a hand merge with two Keychain prompts
followUp: "#221"
---

## What happened

After fix round 2 (`58a78b7`), `URL parity on Preview` failed on five root news redirects that #209 (`616aea3`) had added to `main`: CI tests `refs/pull/208/merge`, but the Preview is built from the branch, which lacked #209 (`git merge-base --is-ancestor 616aea3 origin/85-theme-parity` failed). That counted as the third failure. The Project Manager's restart comment then failed in the dispatcher (`DELETE /issues/208/labels/needs-human: 403`) and fell back to a `build` run, which skipped because the branch exists.

## Workaround

The #174 window merged `main` into `85-theme-parity` by hand (`0b68dc3`, pushed as `chesamel-maintainer` because the merge brings workflow files), then pushed this file as `chesamel-bot` so CI and `Agent review` run. Logged with both causes on #221.
