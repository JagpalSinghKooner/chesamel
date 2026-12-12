# Close an alert, and pause or resume the team, from `#web-pm`

#1047, ADR-0018 decision 6.

The Project Manager can close their alert issues, and pause or resume the team, without opening GitHub. Only the Slack member ID marked Project Manager in `people.json` counts (`pmStep()`). Anyone else's message is recorded only, as before.

## Close

The Project Manager replies `close` alone in a `production-red` or `consolidation-failed` item's thread. Case, spaces and trailing punctuation are ignored. Anything more is a reply, copied to the issue as before. The `slack` job (`CLOSE_THREAD_COMMANDS` in `.github/agents/slack-pm-close-pause-run.ts`, registered in `PM_THREAD_COMMANDS`) does this as `chesamel-bot`:

- it checks the issue is still open and still carries its kind's label (`closeStep()` in `.github/agents/slack-pm-close-pause.ts`), and if not, says why in the thread and changes nothing;
- otherwise `chesamel-records` posts the press's record on the issue, saying "Closed in Slack by <first name>." (below), then `chesamel-bot` closes the issue and replies in the thread.

`close` in any other item's thread is matched by nothing new (a thread command's `match` also gets the item, `closesItem()`), so it is copied to the ticket as any reply is.

Closing `production-red` keeps today's rule. The close is `chesamel-bot`'s, so `production-hold.yml` runs on it as on any close. If it closed before a production check had passed on `main`'s head, the hold stays until one does (`productionHold()`, #218). The reply in the thread says so.

## Pause and resume

The Project Manager posts `pause` or `resume` alone as a new top-level message (`PAUSE_COMMANDS`, registered in `PM_COMMANDS`).

- `pause` opens one issue titled "Paused from Slack by <first name>", labelled `paused`, as `chesamel-bot`, unless a `paused` issue is already open (`pausedBy()`), replies, then `chesamel-records` posts the press's record on it (below). While it is open, the dispatcher starts no frontier ticket (#632) and nothing but the Project Manager's own pull requests merges (#1165, `pause.yml`).
- `resume` posts the press's record on every open `paused` issue, and since #1290 every open `breaker` issue (a failed canary's, which holds only the fill, `docs/agents/handoff.md`'s canary hold), then closes each, and replies. `pause.yml` counts `chesamel-bot`'s close as this resume only when the issue carries `chesamel-records`' `resume` record newer than the pause it lifts (#1240, below). It then posts "Resumed" in `#web-pm` naming who and the run, and turns auto-merge back on. `chesamel-bot`'s close without that record, anyone else's close, and anyone's unlabel but the Project Manager's own, is put back (reopened or relabelled) and posted in `#web-pm` (#1165).
- `pause` while paused, and `resume` with no `paused` or `breaker` issue open, each get a plain reply saying so and change nothing.

Resume must reach the dispatcher (kind `resume`, which runs the restarts that waited and then the fill). Since #1163 the forwarder turns only the Project Manager's own close or unlabel of a `paused` issue into `resume`, never `chesamel-bot`'s. The `slack` job still reads the forwarder's own rule (`toPayload()`, through `forwardsResume()`) on the last issue it closed; that rule now always drops `chesamel-bot`'s close, so the job sends `resume` itself (`repository_dispatch` on `chesamel-bot`'s token), once per "resume". The dispatcher accepts a `resume` sent by `chesamel-bot` as this one, checked by GitHub's real sender, only when every issue its message names (`webPmResumeMessage()`) no longer pauses and carries `chesamel-records`' `resume` record newer than the pause it lifts (#1240, `webPmResumeProblem()` in `.github/agents/dispatch-sender.ts`). It accepts one sent by the forwarder only after it has read the Project Manager's close or unlabel again (`docs/agents/handoff.md`, "Who may send it").

## The press's record (#1249)

Since #1249 (part 3 of #1199), each `pause`, `resume` and `close` leaves a record on the issue it acts on, posted with `chesamel-records`' token by `postRecord()` (`docs/agents/slack/records.md`), so a reader can tell the Project Manager's press from any other `chesamel-bot` close. `chesamel-bot` still opens and closes the issues.

- **The record:** its first line is `<!-- slack-pm-press: <pause|resume|close> #<issue> -->`, its second "Paused from Slack by", "Resumed from Slack by" or "Closed in Slack by" the first name, and its last the run and press line (#1179). `pmPressRecord()` in `.github/agents/slack-pm-close-pause.ts` writes it.
- **The order:** `close` and `resume` post the record before the close, so the close's event finds it. `pause` posts it after opening the issue, whose number GitHub gives, and after its reply.
- **No `chesamel-records` token:** `close` and `resume` record nothing, close nothing, send no resume and fail, saying so. `pause` still pauses, the safe side, then fails, saying the press isn't recorded.
- **The reader:** `pmPressBy(comments, press, issue)` gives the first name and time of `chesamel-records`' newest record for that press on that issue, or null. A copy posted as `chesamel-bot` or anyone else, or a record for another press or issue, never counts.

## Only the record counts (#1240)

Since #1240 (ADR-0019 decision 2, Q2 and Q3 on #1240), `chesamel-bot`'s close of a `paused` issue is the Project Manager's `resume` only with that press's record. One rule decides it for `pause.yml` and the dispatcher: `resumeRecordProblem()` in `.github/agents/slack-pm-close-pause.ts`.

- **Tied to the press:** the record must be `chesamel-records`' `resume` record for that issue (`pmPressBy()`), newer than the pause it lifts (`pausedSince()`: the issue's newest `paused` label or reopen, else its creation). A `paused` issue `pause.yml` reopened keeps its old record, which never counts again.
- **No record, refused loudly:** `pause.yml` puts `chesamel-bot`'s close back (reopens it), comments why and posts it in `#web-pm`; the dispatcher refuses the `resume` (a red run, `Refused (#1163)` with the reason in the run summary) and lifts nothing. There is no fallback: if the record step ever breaks, the Project Manager resumes on GitHub instead, by closing the issue or taking `paused` off.

Tests: `tests/site-agents-slack-pm-close-pause.spec.ts`; for `pause.yml`, `tests/site-agents-pause-freeze.spec.ts`; for the dispatcher, `tests/site-agents-dispatch-sender.spec.ts`.
