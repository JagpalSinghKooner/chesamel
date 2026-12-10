# Close an alert, and pause or resume the team, from `#web-pm`

#1047, ADR-0018 decision 6.

The Project Manager can close their alert issues, and pause or resume the team, without opening GitHub. Only the Slack member ID marked Project Manager in `people.json` counts (`pmStep()`). Anyone else's message is recorded only, as before.

## Close

The Project Manager replies `close` alone in a `production-red` or `consolidation-failed` item's thread. Case, spaces and trailing punctuation are ignored. Anything more is a reply, copied to the issue as before. The `slack` job (`CLOSE_THREAD_COMMANDS` in `.github/agents/slack-pm-close-pause-run.ts`, registered in `PM_THREAD_COMMANDS`) does this as `chesamel-bot`:

- it checks the issue is still open and still carries its kind's label (`closeStep()` in `.github/agents/slack-pm-close-pause.ts`), and if not, says why in the thread and changes nothing;
- otherwise it comments "Closed in Slack by <first name>.", closes the issue and replies in the thread.

`close` in any other item's thread is matched by nothing new (a thread command's `match` also gets the item, `closesItem()`), so it is copied to the ticket as any reply is.

Closing `production-red` keeps today's rule. The close is `chesamel-bot`'s, so `production-hold.yml` runs on it as on any close. If it closed before a production check had passed on `main`'s head, the hold stays until one does (`productionHold()`, #218). The reply in the thread says so.

## Pause and resume

The Project Manager posts `pause` or `resume` alone as a new top-level message (`PAUSE_COMMANDS`, registered in `PM_COMMANDS`).

- `pause` opens one issue titled "Paused from Slack by <first name>", labelled `paused`, as `chesamel-bot`, unless a `paused` issue is already open (`pausedBy()`). While it is open, the dispatcher starts no frontier ticket (#632) and nothing but the Project Manager's own pull requests merges (#1165, `pause.yml`).
- `resume` closes every open `paused` issue and replies. `pause.yml` counts `chesamel-bot`'s close as this resume (until #1240 reads #1199's record of the press instead), posts "Resumed" in `#web-pm` naming who and the run, and turns auto-merge back on. Anyone else's close, and anyone's unlabel but the Project Manager's own, is put back (#1165).
- `pause` while paused, and `resume` while not paused, each get a plain reply saying so and change nothing.

Resume must reach the dispatcher (kind `resume`, which runs the restarts that waited and then the fill). Since #1163 the forwarder turns only the Project Manager's own close or unlabel of a `paused` issue into `resume`, never `chesamel-bot`'s. The `slack` job still reads the forwarder's own rule (`toPayload()`, through `forwardsResume()`) on the last issue it closed; that rule now always drops `chesamel-bot`'s close, so the job sends `resume` itself (`repository_dispatch` on `chesamel-bot`'s token), once per "resume". The dispatcher accepts a `resume` sent by `chesamel-bot` as this one, checked by GitHub's real sender, and one sent by the forwarder only after it has read the Project Manager's close or unlabel again (`docs/agents/handoff.md`, "Who may send it").

Tests: `tests/site-agents-slack-pm-close-pause.spec.ts`.
