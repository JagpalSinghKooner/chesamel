# Triage Labels

The skills speak in terms of five canonical triage roles. This file maps those roles to the actual label strings used in this repo's issue tracker.

| Label in mattpocock/skills | Label in our tracker | Meaning                                  |
| -------------------------- | -------------------- | ---------------------------------------- |
| `needs-triage`             | `needs-triage`       | Maintainer needs to evaluate this issue  |
| `needs-info`               | `needs-info`         | Waiting on reporter for more information |
| `ready-for-agent`          | `ready-for-agent`    | Fully specified, ready for an AFK agent  |
| `ready-for-human`          | `ready-for-human`    | Requires human implementation            |
| `wontfix`                  | `wontfix`            | Will not be actioned                     |

When a skill mentions a role (e.g. "apply the AFK-ready triage label"), use the corresponding label string from this table.

Edit the "Label in our tracker" column to match whatever vocabulary you actually use.

## Site Agent labels (ADR-0009)

These are this repo's own, beyond the five triage roles:

| Label | Meaning |
| --- | --- |
| `role:developer`, `role:reviewer`, `role:coordinator`, `role:content-writer`, `role:designer`, `role:seo-specialist`, `role:harness-developer` | The one Role that works the ticket (#23, #79 to #82; `role:harness-developer`, a gate ticket, #630). The dispatcher never starts a ticket without exactly one, such as a split parent |
| `in-progress` | The dispatcher started this ticket; cleared on merge or on a `needs-info` / `needs-human` stop (#17) |
| `needs-human` | The fix rounds ran out, a run hit a cap, or the Reviewer's output didn't match its schema; on the ticket and its pull request. Only the Project Manager's own account restarts it, which starts one more fix round (#24) |
| `agent-pr` | A pull request the Developer job opened, as against one from the Project Manager or a local window (#17) |
| `status` | The pinned Site Agent status issue (#77) |
| `change-request` | A request issue for the Coordinator to split into Role tickets: the Project Manager's own requests on GitHub from #79, and Requesters' Change Requests from Slack from #18 (#16 uses it to find a Change Request's pull requests) |

**`Agent review` and fix rounds** (#24) aren't labels: `Agent review` is a check run on the pull request's head, and fix rounds are counted from its history, never from labels, which the bot can edit. See `GLOSSARY.md`.
