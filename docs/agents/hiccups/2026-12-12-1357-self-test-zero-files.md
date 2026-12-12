---
date: 2026-12-12
ticket: 1357
cost: a false failure in #web-pm after #1348's merge, a re-run, and this ticket
followUp: "Fixed in #1357: the self-test reads the merge's files with git on a full, tree-only checkout"
---

## What happened

The first Slack self-test after #1348's merge (run 48961432401, attempt 1) logged `Merge bb9f5bd: 0 files changed`, though that merge changed `worker/**`. So it didn't wait for `worker-deploy.yml`, sent its test message 20 seconds before the new Worker was live, got no reply and told `#web-pm` it had failed. `slack-self-test-run.ts` took the files only from the push event's per-commit `added`, `modified` and `removed` lists (`changedFiles()`), and its checkout was shallow, so nothing else could read them. Unverified: why GitHub sent those lists empty for that merge; the run's event payload wasn't readable from this run (no `gh api`).

## Workaround

None needed once built: `mergeFiles()` now reads `git diff --name-only <before> <after>` (else the commit against its first parent, else the event's lists) on a checkout with `fetch-depth: 0` and `filter: blob:none`, as `security-events.yml` already did. A spec reproduces the 0 on a depth-1 clone with empty event lists, and reads the right files on a full clone.
