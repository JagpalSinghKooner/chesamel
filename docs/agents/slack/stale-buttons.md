# Stale buttons come off

One Slack feature of the relay. `AGENTS.md`'s Slack summary links every file in this folder, one file per feature (#1008).

**Stale buttons come off** (#932, the Project Manager's answer Q3; `takeButtonsOff()` in `.github/agents/slack-buttons.ts`, tests in `tests/site-agents-slack-stale-buttons.spec.ts`): the request's state keeps the Slack `ts` of the messages carrying the current Request Summary's buttons (the summary and its 24-hour reminder, `buttons`), and once that summary is replaced (a revised summary or a round of questions), confirmed, cancelled, closed after 5 days or dropped as a late change, Slack's `chat.update` edits each to the same words without its buttons, so nobody presses a stale one; a Slack error there is logged, never a stop.
