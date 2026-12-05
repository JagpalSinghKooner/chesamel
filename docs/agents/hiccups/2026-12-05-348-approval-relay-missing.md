---
date: 2026-12-05
ticket: 348
cost: one manual Policy run and a few minutes
followUp: none
---

## What happened

The Project Manager's approval of PR #397 (head deb19cc, 21:06 UTC) started no `Policy: #397 approval relay` run: the Policy workflow's list showed relays for #403, #431 and #436 around it, none for #397, so its `Policy check` stayed "approval only". `chesamel-bot` can't start the workflow itself (`gh workflow run policy.yml -f pr=397` printed `HTTP 403: Resource not accessible by integration`).

## Workaround

Ran Actions > Policy on `main` with `pr=397` from the Project Manager's account in Chrome. Meanwhile the after-merge job merged `main` into #397 (#403 had landed), so its head moved and the approval had to be given again on the new head.
