# Unanswered questions and Add something

One Slack feature of the relay. `AGENTS.md`'s Slack summary links every file in this folder, one file per feature (#1008).

**Unanswered questions and Add something** (#939, Q6 on #18): a Requester's round of questions, or an Add something waiting for its reply, records when it was asked (`waitStarts()` in `.github/agents/slack-remind.ts`) and is timed by `slack-due.ts` as a Request Summary is: one plain reminder line in its thread 24 hours later (no buttons, and no stand-ins), then closed as not planned 5 days after it was asked with the note that they can post again, or on a late change only the change dropped; plain calendar time, no `cron:` line. An answer copied from the thread stops the clock (`waitAnswered()`), so a slow or stopped intake never reminds or closes someone who answered, and a Project Manager's round on GitHub is never timed. Tests in `tests/site-agents-slack-unanswered.spec.ts`.
