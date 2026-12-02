---
date: 2026-12-02
ticket: 175
cost: two production-red issues (#210, #212) that couldn't roll back; production stayed on the rehearsal break for about 50 minutes (a console message on chesamel.pages.dev only)
followUp: none, fixed in #211
---

## What happened

The first rollback rehearsal failed before rolling back: in `production-check.yml`'s rollback job, `actions/setup-node` reads `.node-version`, but the job's sparse checkout had `sparse-checkout-cone-mode: false`, which checks out only the listed paths, so the file was missing and the step failed. The issue still opened and said "Not rolled back: the rollback step left no result", so the failure was loud. #192's tests read the workflow's text but never ran this job.

## Workaround

#211 lists `.node-version` in that checkout and adds `tests/site-agents-workflow-node-version.spec.ts`, which fails for any job with cone mode off that reads `.node-version` without listing it. The next run rolled back for real (#214).
