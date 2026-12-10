# Alerts to the Project Manager in #web-pm

**Alerts** (#373, `docs/agents/slack/alerts.md`): Consolidation's Alert job posts one message there each time it opens or comments on its `consolidation-failed` issue (the `web-pm` job leaves that issue's `needs-human` to it), and a Slack error never fails it.

Ticket #373. The Project Manager, 8 Dec 2026: "production-red, consolidation-failed and needs-human each post to #web-pm through .github/agents/slack.ts."

GitHub stays the record and its @mentions carry on. Each alert is one top-level message in `#web-pm` (the `project-manager` channel in `.github/policy/channels.json`) that names the event and links the issue or pull request. Nothing from the issue's body goes into the message, because the repository is public.

## What posts, and where from

| Event | Item kind | Posted by |
|---|---|---|
| `needs-human` added by `chesamel-bot` to a ticket or pull request | `needs-human` | `status.yml`'s `web-pm` job (#865, `slack-pm-post.ts` `MODE=label`) |
| A `production-red` issue opens (it opens carrying `needs-human`) | `production-red` | the same job |
| A `consolidation-failed` issue opens (a failed Consolidation run) | `consolidation-failed`, "Consolidation failed" | `consolidation.yml`'s `alert` job (`consolidation-alert.ts`) |
| A failed run comments on the open `consolidation-failed` issue | `consolidation-failed`, "Consolidation failed again" | the same job |
| A successful run comments on the open `consolidation-failed` issue | `consolidation-failed`, "A later Consolidation run succeeded" | the same job |

The message text is built by `consolidationAlertItem()` and `pmItemMessage()` in `.github/agents/slack-pm.ts`.

Security events (a merge changing the system's own files, a settings change, a resume, a burst of failed Slack signature checks) post there too, as listed in [security-events.md](security-events.md) (#1170).

## Rules

- **One message per event.** The Alert job runs once per Consolidation run, in its own `consolidation-alert` concurrency group, and posts once after its GitHub write. A `consolidation-failed` issue's `needs-human` label is skipped by the `web-pm` job (`labelItem()`, `CONSOLIDATION_FAILED`), so its opening is never posted twice.
- **No repeats.** Nothing re-posts the same issue and event. Only a new opening or a new comment makes a new message.
- **A Slack failure never fails the job.** A Slack error, or no `SLACK_BOT_TOKEN`, is a `::warning::` in the run summary. The GitHub issue or comment is still made first.
- **No buttons.** A reply in the thread is handled as any `#web-pm` reply is (`slack-pm-receive.ts`): it is written on the issue.
- **A label the Project Manager adds by hand** isn't posted back to them, as #865 settled.

## The workflow change

`consolidation.yml`'s `alert` job gets `SLACK_BOT_TOKEN` from the `agents` environment, which it already used, and checks out `.github/policy` beside `.github/agents` for `channels.json`. Its permissions, its `if:` and the `cron:` line are unchanged.

## Tests

`tests/site-agents-slack-alerts.spec.ts`.
