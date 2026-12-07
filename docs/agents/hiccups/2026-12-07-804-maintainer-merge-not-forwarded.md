---
date: 2026-12-07
ticket: 790
cost: the Harness lane sat idle 40 minutes
followUp: #807
---

## What happened

#804 merged through auto-merge that `chesamel-maintainer` had turned on, so the `pull_request_target` closed event named `chesamel-maintainer[bot]` as sender. The forwarder dropped it (`Not forwarded: pull_request_target/closed from chesamel-maintainer[bot]`), so the after-merge job never ran: #790 stayed open with `in-progress` and #791 didn't start.

## Workaround

The local window sent the `merged` dispatch by hand. Fixed in #807 (PR #809): a merge by `chesamel-maintainer` is forwarded as kind `merged`.
