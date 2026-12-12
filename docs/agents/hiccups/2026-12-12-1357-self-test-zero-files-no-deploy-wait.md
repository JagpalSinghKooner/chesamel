---
date: 2026-12-12
ticket: 1357
cost: one false "Slack self-test failed" in #web-pm and a red run after #1348's merge; a re-run passed in about 41 seconds
followUp: "#1357"
---

## What happened

The first Slack self-test after #1348 merged (run 48961432401, attempt 1) logged `Merge bb9f5bd: 0 files changed`, though the merge changed `worker/**`. So it didn't wait for `worker-deploy.yml`, sent its signed test message at 10:08:00, and the deploy only finished at 10:08:20. The old Worker didn't know `#web-selftest`, so no reply came in 10 minutes.

## Workaround

Re-ran the self-test once the Worker was deployed: it passed in about 41 seconds. Likely cause: the job's shallow, sparse checkout has no parent commit to diff against.
