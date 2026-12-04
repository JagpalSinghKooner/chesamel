---
date: 2026-12-04
ticket: 310
cost: one follow-up nearly lost; caught only by reading the body before approving
followUp: "#337"
---

## What happened

Before approving #305 for the #310 check, its `## Follow-ups` section had two of its three items. The fix round's body rebuild on 835098d had dropped "The Blog listing's paging is one page off live's" (`kind: decide`), which was in the body on 4 Dec before the round, and which no ticket tracked. Nothing flags a dropped follow-up: the merge just never opens its ticket. It was put back by hand as chesamel-bot, and the merge opened it as #336.

## Workaround

Read the `## Follow-ups` section against the previous body before approving a pull request whose body a fix round rebuilt. #337 asks for the body in the fix-round context.
