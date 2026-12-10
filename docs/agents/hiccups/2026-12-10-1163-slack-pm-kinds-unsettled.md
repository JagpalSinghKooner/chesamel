---
date: 2026-12-10
ticket: 1163
cost: one needs-info stop and a restart
followUp: Settled by the Project Manager's answer B on #1163 (2026-12-10T08:33:55Z); the tightening is a parked follow-up of this pull request
---

## What happened

The ticket said "the Slack PM kinds" count only when the forwarder relayed a GitHub event the Project Manager sent, but `slack-pm-restart` (`slack-pm-receive.ts`) and the `#web-pm` "resume" (`slack-pm-close-pause-run.ts`) never come through such an event: chesamel-bot sends them from the `slack` job. Read literally, both #web-pm features would have stopped working.

## Workaround

Asked, with options. The Project Manager chose B: those two stay chesamel-bot's, checked by GitHub's real sender, and a parked follow-up tightens them once #1199 lands.
