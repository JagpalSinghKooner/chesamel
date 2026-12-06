---
date: 2026-12-06
ticket: 586
cost: a few minutes ruling it out
followUp: none
---

## What happened

Running the touched specs on the Harness Developer's runner, three tests in `tests/site-agents-harness-push.spec.ts` (a spec this ticket doesn't touch) failed with `fatal: cannot use bare repository '/tmp/harness-push-…/origin.git' (safe.bareRepository is 'explicit')`. `git config --get safe.bareRepository` printed `explicit` on this runner, so git refuses the spec's local bare origin. The other 1,431 specs passed.

## Workaround

None needed for this ticket: the spec reads nothing it changes, and CI's own runner runs it on the pull request.
