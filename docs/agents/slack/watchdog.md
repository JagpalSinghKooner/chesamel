# The watchdog for a silent queue

**The watchdog** (#1295, ADR-0020, the #1235 grill's decision 8): every 30 minutes, a check with no model looks for a queue that has gone quiet. If it finds one, it runs the fill once. If the queue is still stuck on the next check, it posts once in `#web-pm`. The rules are in `.github/agents/health-rules.ts` and the script in `.github/agents/health.ts`. Tests are in `tests/site-agents-watchdog.spec.ts`.

Never a `cron:` line in `.github/workflows/**`: GitHub's `schedule` drops most runs (#265).

## The timer

The Slack relay Worker (`worker/`) has a Cloudflare cron trigger, `*/30 * * * *` in `worker/wrangler.toml`'s `[triggers]`. Each tick calls the Worker's `scheduled()` (`worker/src/relay.ts`). That mints chesamel-slack's installation token, as the relay does for a message, and sends `repository_dispatch` kind `health`. The payload carries no Slack words. A GitHub error is logged in Workers Logs and the next tick tries again.

The dispatcher's `health` job runs only on kind `health` sent by `chesamel-slack[bot]`. It reads nothing else from the payload. Every other job still refuses anything chesamel-slack sends, so the Worker's key can start this check and the `slack` job, nothing more.

## What counts as a stall

A **Role run** is a run of a builder or the Designer on a ticket (`<Role>: <mode> #<n>`), or a Coordinator `refresh`, which holds its ticket's slot (#633). A Coordinator `watch`, `split` or `check` and an `Agent review` are not Role runs, so they never hide a stall.

- **No start:** a lane has a free slot and an unblocked `ready-for-agent` ticket, and no Role run has started for 30 minutes. "Free slot and unblocked" is what the fill's own `plan()` would start (`engine.ts`), with blockers read as the fill reads them.
- **No finish:** a ticket is `in-progress`, and no Role run has finished for 3 hours. A Role run still running counts as a finish from its start, since a run is capped at 120 minutes. An `awaiting-pm` ticket waits for the Project Manager, not the queue, so it never counts.

**Never a stall** while an issue labelled `paused`, `breaker` (a failed canary's, #1290, or #1292's) or `production-red` is open. The same goes while a run of `usage-limit-wait.yml` is queued or sleeping, which covers both the usage limit and GitHub's API limit.

## What happens

| Check | Stall? | Does |
|---|---|---|
| First to find it | yes | Sends kind `freed` as chesamel-bot, so the fill runs again |
| The next | still | Posts one message in `#web-pm` naming each lane, its tickets and since when, with a link to the check's run |
| Any later | still | Nothing |
| Any | no | Forgets the stall, so a new one pokes and posts again |

A stall in either lane or shape counts as one stall while any of them lasts.

## State between checks

The job keeps `.health/state.json` in the Actions cache (`health-<run id>-<attempt>`, restored by the prefix `health-`). It holds when the fill was poked and whether `#web-pm` was told. A run saves a new entry only when the state changed. A missing or broken state counts as no stall, so the worst case is one more poke. A failed Slack post keeps the old state, so the next check tries again. A failed poke fails the job and saves nothing.

## Tokens

- The job's own token, with `actions: read` and `issues: read`, reads the Role runs and limit waits. chesamel-bot's App has no Actions permission.
- chesamel-bot's token (`permission-contents: write` for `repository_dispatch`, `permission-issues: read`) reads the open issues and blockers and sends the poke. It is on the map in `.github/agents/apps.ts` as `dispatcher.yml:health`.
- `SLACK_BOT_TOKEN` posts in `#web-pm` (the `project-manager` channel in `.github/policy/channels.json`).

## Not done here

Restarting one stalled ticket is the Coordinator's `watch` (#632).
