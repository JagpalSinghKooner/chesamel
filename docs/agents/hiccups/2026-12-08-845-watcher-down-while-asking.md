---
date: 2026-12-08
ticket: 845
cost: #914 waited 5 hours for the Project Manager's approval with every other check green, holding the one Harness slot
followUp: none
---

## What happened

The local window watches the queue with a 30-minute watcher it restarts each time it ends. At about 23:40 UTC it asked the Project Manager a question in the chat (#913) and waited for the answer. The watcher ended while the question was open, and the window couldn't restart it until the answer came at about 04:40. Meanwhile #914 (#845's pull request) had a green `Agent review` from 23:38 and waited only for the Project Manager's approval, which the window gives under their standing instruction. It was approved at 04:45, so the Harness lane (1 slot) did nothing for about 5 hours.

## Workaround

Restart the watcher before asking the Project Manager anything in the chat, so it keeps running while the question is open.
