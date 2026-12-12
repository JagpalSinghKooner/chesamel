---
date: 2026-12-12
ticket: 1128
cost: the test-first red run read the files after the fix, so the red had to be shown again with a stash and a second run (about 3 minutes)
followUp: none
---

## What happened

The new spec reads only `AGENTS.md` and three docs, but `npx playwright test tests/site-agents-agents-md-saved-copy.spec.ts` built and served the whole site first (the same cause as `2026-12-10-1225-engine-specs-build-the-site.md`), passed the tool's 2-minute limit and went to the background. The edits went in while it built, so its "red" run read the fixed files and passed (3 passed, 2.6m), and the failure the test-first step needs was never seen.

## Workaround

Stashed the doc edits with `git stash`, ran the spec again (3 failed, each on the missing words), then `git stash pop` and ran it green, with a longer tool timeout in the foreground.
