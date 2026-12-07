---
date: 2026-12-07
ticket: 867
cost: one browser attempt; the Project Manager's answer went through their own `gh` login instead
followUp: none
---

## What happened

The local window posted the Project Manager's answers on #867 from their account. Claude in Chrome had reconnected between two uses, and its new tab group opened in a Chrome window signed out of GitHub ("Sign in to comment"). The window can't sign in for the Project Manager, so it posted the comment with `PM_ACCOUNT=yes env -u GH_TOKEN gh issue comment`, after the Project Manager's yes in the chat. The comment restarted #867 as expected.

## Workaround

When a Chrome tab shows GitHub signed out, don't sign in: use the `PM_ACCOUNT=yes` mark for that one command, only after the Project Manager's yes in the chat.
