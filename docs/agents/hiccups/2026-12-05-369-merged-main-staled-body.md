---
date: 2026-12-05
ticket: 369
cost: a send-back on pull request #397 and a fix run, for prose only
followUp: none
---

## What happened

Pull request #397's body and handoff said live's grey slash was "already in docs/changes-from-live.md's row 'The breadcrumb's slash is drawn in the steps' colour', given to #368's follow-up ticket". Merging `main` (6807d79, "Breadcrumb slash in live's grey at half opacity (#398)") removed that row, but the merge changed no file the body names by line, so the body kept citing it. `Agent review` sent it back (ADR-0010 decision 5).

## Workaround

After every `git merge origin/main`, grep `docs/changes-from-live.md` for each register row the pull request body and handoff quote (`grep -n -i slash docs/changes-from-live.md` found none here), and rewrite any claim whose row has gone.
