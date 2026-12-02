---
date: 2026-12-02
ticket: 177
cost: A few minutes; one open question for the Project Manager
followUp: none
---

## What happened

Q4 on #177 says the `Apply` job of `consolidation.yml` gains `issues: write`. That job already opens everything as `chesamel-bot` through an App token minted with `permission-issues: write` (for the `consolidation` label), so the job-level `issues: write` on `GITHUB_TOKEN` is never used by `consolidation-apply.ts`.

## Workaround

Added it as settled, with a comment saying the tickets are opened with chesamel-bot's token, and asked the Project Manager whether to keep it or drop it for least privilege.
