---
date: 2026-12-08
ticket: 864
cost: one failed step of the strict test and a settings change, about 5 minutes
followUp: none
---

## What happened

In #864's strict test, a direct message to the Coordinator bot was impossible: Slack showed "Sending messages to this app has been turned off". The manifest #862 used (on #863) set the bot user but not App Home's Messages tab, so "Allow users to send Slash commands and messages from the messages tab" was off, and ADR-0016 decision 7's pointer reply could never fire.

## Workaround

The local window turned the setting on under the app's App Home page; the next direct message got "Please post your request in one of the #web- channels" and dispatched nothing. A Slack app made from a manifest should set `features.app_home.messages_tab_enabled` and `messages_tab_read_only_enabled: false` when people are meant to message it.
