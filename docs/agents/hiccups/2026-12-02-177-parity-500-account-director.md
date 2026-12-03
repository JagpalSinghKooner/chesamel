---
date: 2026-12-02
ticket: 177
cost: two failed CI attempts and one extra commit on PR #245
followUp: none
---

## What happened

`URL parity on Preview` failed twice on PR #245 (run 46994835734, attempts 1 and 2), each time with one address: "/careers/account-director/: expected a page, got 500". The pull request changes no site file. Probing the same Preview (`curl -s -o /dev/null -w '%{http_code}' https://de1b7ff5.chesamel.pages.dev/careers/account-director/`, six times) and production printed 200 every time, and the same check was green on PRs #243 and #238. `chesamel-bot` can't re-run a workflow run (`gh run rerun` printed "Resource not accessible by integration").

## Workaround

Pushed this hiccup file as a new commit, which starts CI again.
