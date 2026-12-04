---
date: 2026-12-04
ticket: 308
cost: one retry
followUp: none
---

## What happened

Editing #308's body with zsh's `${body/old/new}`, where `old` held escaped backticks, matched nothing, so `gh issue edit --body` wrote the body back unchanged and reported success. Only a grep afterwards showed the edit hadn't happened.

## Workaround

Edit ticket bodies with a short Python script that asserts the old text is there before replacing it, then check the result.
