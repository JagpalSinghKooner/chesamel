# Where a Slack record's trust comes from

Ticket #1131. The Project Manager decided it on 9 Dec 2026: "Security is important".

A press in Slack leaves a record on GitHub, and a check or a job later acts on it. Every Role and every model job posts as `chesamel-bot`. So a record is trusted only when it was written by a sixth GitHub App, `chesamel-records`. No Role holds that App.

## Who holds the key

- `chesamel-records` has Issues and Pull requests write, and Metadata read. Its key is the secret pair `CHESAMEL_RECORDS_APP_ID` and `CHESAMEL_RECORDS_PRIVATE_KEY` in the `agents` environment, which only `main` may use.
- One step reads the key: the `records` step of `dispatcher.yml`'s `slack` job (`RECORDS_TOKENS` in `.github/agents/apps.ts`).
- That job runs only on a Slack event that the Worker checked with Slack's signature and sent as `chesamel-slack`. It runs no model.
- The step hands the token only to `slack-receive.ts`, as `RECORDS_TOKEN`. Three functions in `.github/agents/slack-records.ts` use it: `postRecord()` posts records only, plus the undo note below; since #1247 `openRequest()` opens `slack-request` issues only (below); and since #1248 `openUndoTicket()` opens undo tickets only.
- There is no fallback to `chesamel-bot`. Without the secrets, a press records nothing, a new Slack message opens no request, an Undo opens no ticket, and the `slack` job fails, saying so.

## The records, and who reads them

Each reader trusts only `RECORDS_LOGIN` (`chesamel-records[bot]`, in `.github/policy/slack-approved.ts` and its copy in `.github/agents`). A copy posted as `chesamel-bot` or anyone else never counts.

| Record | First line | Unlocks | Readers |
| --- | --- | --- | --- |
| A Requester's Approve (#950, a stand-in's too, #953) | `<!-- slack-approved: <sha> -->` | the merge of a Slack request's pull request | `Policy check` (`approvedBy()`), `slack-receive.ts`, the Preview reminder (`previewDue()`) |
| The Project Manager's Approve (#951, #865, #1046, an undo's #970) | `<!-- slack-approved-pm: <sha> -->` | the merge, their list (`PM_ONLY_PATHS`) included | `Policy check` (`pmApprovedBy()`), `slack-receive.ts`, `slack-undo-run.ts`, the status issue |
| A Lesson answer (#865, #1048, #1132) | `<!-- slack-lesson: <batch> L2 approve <pin> -->` (or `reject`, with no pin) | a Lesson pull request's merge; a Reject drops that Lesson | `Policy check` (`lessonsAnswered()` in `.github/policy/lessons.ts`), `slack-pm-receive.ts`, consolidation's `answer` job (its `if:` and `consolidation-pr.ts`) |
| A Needs changes press (#952, #974) | `<!-- slack: needs-changes #<pr> <sha> -->` | the count that sends a request to the Project Manager, and their restart taking `needs-human` off its pull requests | `slack-receive.ts`, `restart()` in `dispatch.ts`, the progress reply (`slack-progress.ts`) |
| The Requester's Needs changes reply (#952) | `<!-- slack-needs-changes: <sha> -->` | a fix run's input, a Diary entry, "already gone back" | `context.ts` (`slackFixInput()`), `diary.yml` and `diary-run.ts`, `slack-receive.ts`, `previewDue()` |
| A pause, resume or close press in `#web-pm` (#1047, #1249) | `<!-- slack-pm-press: <press> #<issue> -->` | a `resume` record, newer than the pause it lifts: `chesamel-bot`'s close of that `paused` issue as the `#web-pm` resume (#1240) | `pause.yml` (`pause-run.ts`) and the dispatcher's `resume` (`webPmResumeProblem()`), both through `resumeRecordProblem()` and `pmPressBy()` in `.github/agents/slack-pm-close-pause.ts` (`pm-close-pause.md`) |
| The Project Manager's reply in a `#web-pm` item's thread, copied onto its ticket (#865, #1240) | `<!-- slack-pm-reply -->` | `slack-pm-restart`, when newer than the ticket's newest stop label | the dispatcher (`pmReplyProblem()` in `dispatch-sender.ts`); every context reader shows it as the Project Manager's comment (`isTrustedComment()` in `engine.ts`) |

### The undo ticket and its note (#1248)

The `slack` job also writes what an Undo press opens (#970) with `chesamel-records`' token. `undoLive()` in `slack-undo-run.ts` opens the undo ticket and posts its note; `chesamel-bot` still adds `ready-for-agent` afterwards. Both end with the run and press line below.

| Written | First line | Readers, each trusting only `chesamel-records` |
| --- | --- | --- |
| The undo ticket (an issue) | `<!-- slack-undo: pr=<n> sha=<sha> thread=<ts> -->` | `Policy check` (`slackUndo()` in `run.ts`), `tellUndone()`, `undoWaiting()`, through `trustedUndoOf()` in `.github/policy/slack-undo.ts` (its byte-for-byte copy `.github/agents/slack-undo-mark.ts` outside the `Policy check`) |
| Its note on the merged pull request | `<!-- slack-undo-ticket: <n> -->` | `undoLive()`, through `undoTicketOf()` in `slack-undo.ts` |

An undo ticket only `chesamel-records` opened still has to start and be built. So the dispatcher, the Role's context and the Reviewer's context trust it as if `chesamel-bot` wrote it (`isTrustedTicket()` in `engine.ts`). Nothing else `chesamel-records` writes is trusted that way, and its comments on a ticket never are, but for the Project Manager's `#web-pm` reply, which context shows as their comment (below, #1240).

## Which run and press wrote it

Since #1179 (finding M13 of #1134), every record ends with one line naming the run that posted it and the Slack press behind it:

`<!-- slack-record-by: run <run URL> user <Slack member ID> action <action id> -->`

- The run is the `slack` job's own (`runUrl()`, from the variables GitHub Actions sets, with its attempt). A record with no run is never posted.
- The user and action id are the press's (`pressOf()`), the same ids the Worker logs to Workers Logs (`relay.md`). A typed reply, the Needs changes reply, has no button, so it says `action none`.
- `postRecord()` adds the line, so no record can leave it out, and refuses a user, action or run that could break the line. `recordBy()` reads it back.
- Readers decide from a record's first lines only, so the line changes nothing they decide. The Needs changes reply's words reach the Diary and the fix run without it (`changesFeedback()`).
- Records posted before #1179 have no such line.

## Why a copied record never counts

- An Approve or a Needs changes record names the head commit it is for. A later push has another head, so the record no longer matches.
- A record lives on the pull request or request the press named, and `chesamel-records` writes nowhere else. Text copied onto another pull request is written by whoever copied it, so it never counts.
- A Lesson answer names its batch, and each Lesson pull request has its own batch.

## The `slack-request` issue

Since #1247 (part 1 of #1199), the `slack` job opens each new Slack message's `slack-request` issue with `chesamel-records`' token: `openRequest()` in `.github/agents/slack-records.ts`, called by `intake()` in `slack-receive.ts`. It refuses a body that isn't a request's record (its `<!-- slack-request: … -->` marker), and, with no token, opens nothing and fails, as a press does.

- **Who counts:** only a `slack-request` that `chesamel-records` opened (`SLACK_REQUEST_AUTHOR` in `.github/agents/engine.ts`). One `chesamel-bot` opened starts no intake and counts nowhere.
- **Who reads it:** the dispatcher's `intake` gate (`slackRequester()` and `coordinatorMode()`), every `isSlackRequest()` (in `slack-approval.ts` and both copies of `slack-approved.ts`), the Policy check's chain (`chainProblem()` in `.github/policy/slack-chain.ts`), and the Coordinator's context and apply.
- **The `slack` job's other readers:** its record lookups, reminders, overlaps, the leaver hand-over, the progress replies and the `#web-pm` items.
- **A Role ticket's context:** shows a `chesamel-records` request's body under `## Parent` (`isTrustedBody()` in `engine.ts`). `chesamel-records` still starts, labels and comments nothing that `isTrusted()` guards.
- **Edits stay `chesamel-bot`'s:** comments, labels and the intake state edited on the issue after it opens, as decided below.
- **Requests opened before #1247:** `chesamel-bot` opened them, so they no longer count. The Requester posts again for a new one.

## Pause, resume and close

Since #1249 (part 3 of #1199), each `pause`, `resume` and `close` press in `#web-pm` (#1047) leaves a `chesamel-records` record on the issue it acts on, the first table's sixth row (detail in `pm-close-pause.md`). `chesamel-bot` still opens and closes the issues. Since #1165 a `paused` issue also freezes merges, and since #1240 `pause.yml` and the dispatcher count `chesamel-bot`'s close of it as the `#web-pm` resume only with this press's `resume` record, newer than the pause it lifts. Without one, `pause.yml` reopens the issue and the dispatcher refuses the `resume`, loudly; the Project Manager resumes on GitHub instead.

The Project Manager decided on 9 Dec 2026 ("C, then A", on #1131) that #1131 moves only the first table's first five records, and #1199 moves what the `slack` job itself writes. All three of #1199's parts have landed: #1247 the `slack-request` issue, #1248 the undo ticket and its note, and #1249 these press records.

## The Project Manager's `#web-pm` reply

Since #1240 (Q1 on #1240, ADR-0019 decision 2), the Project Manager's reply in a `#web-pm` item's thread is written on its ticket or pull request by `chesamel-records` (`pmReplyComment()` in `slack-pm.ts`, posted by `reply()` in `slack-pm-receive.ts` through `postRecord()`), before the `slack` job sends `slack-pm-restart`. With no token nothing is written or restarted, and the job fails.

- **The restart:** the dispatcher accepts `chesamel-bot`'s `slack-pm-restart` only when the ticket carries this record, newer than its newest `needs-info` or `needs-human` label, the replay rule the Project Manager's GitHub comment has (`pmReplyProblem()`); otherwise it refuses it, loudly, and restarts nothing.
- **Still read as their comment:** context files (`context.ts`, `context-rules.ts` for the parent, and the Coordinator's, Designer's, Reviewer's, `pr-check` and `refresh` contexts) show it with the Project Manager's and `chesamel-bot`'s comments (`isTrustedComment()` in `engine.ts`). No other `chesamel-records` comment counts there, and none starts, labels or restarts anything `isTrusted()` guards.
- **Replies before #1240** were `chesamel-bot`'s. They still show in context as any `chesamel-bot` comment does.

## Checked, and staying `chesamel-bot`'s

The Project Manager decided these stay `chesamel-bot`'s (9 Dec 2026, on #1131). They are machine state, not a person's press, and #1161 protects them, because no model will hold `chesamel-bot`'s write token. Their key never goes to a job that acts on a model's output.

- **`<!-- slack-undone: <sha> -->`**, written by production-check.yml's `live` job (`tellUndone()` in `slack-undo-run.ts`). It only stops a repeated message.
- **The Coordinator's `pr-send-back`** on a Slack request's pull request, written by its apply job (`pr-check-apply.ts`).
- **The Preview and its reminder**: `<!-- slack-preview: <sha> -->` (the Coordinator's apply job) and `<!-- slack-preview-reminded: <sha> -->` (the `slack-due` jobs).
- **The `slack-request` issue's intake state** (`slack-intake-state`, `stage: confirmed`) where it is edited outside the `slack` job: `coordinator-apply.ts`, `slack-split.ts`, `slack-remind.ts` and `slack-running-late.ts`.
- **Restarts** (`slack-restart`, `slack-pm-restart`, `slack-check`). These are `repository_dispatch` kinds, not comments. The dispatcher takes them only from `chesamel-bot`, and no Role's commands can send one. Since #1240 `slack-pm-restart` also needs the Project Manager's reply as `chesamel-records`' record (above).
- **`<!-- slack-change: <kind> -->`**, a Role ticket's first line (#951). It only adds waits, and an unreadable one waits for the Project Manager.
- **`<!-- slack-live: <sha> -->`** (#953). It only stops "It's live" being posted twice.

## Records made before #1131

Records on open pull requests made before this change were posted as `chesamel-bot`, so they no longer count. The Project Manager, or the Requester, presses Approve again where one is needed. A Lesson pull request already open needs its Lessons answered again.

Tests: `tests/site-agents-slack-records.spec.ts`; for the run and press line, `tests/site-agents-record-provenance.spec.ts`; for the `slack-request` issue, `tests/site-agents-slack-request-author.spec.ts`; for the undo ticket and its note, `tests/site-agents-slack-undo.spec.ts`; for pause, resume and close, `tests/site-agents-slack-pm-close-pause.spec.ts`; for the readers of the resume and the reply (#1240), `tests/site-agents-dispatch-sender.spec.ts`, `tests/site-agents-pause-freeze.spec.ts` and `tests/site-agents-slack-pm.spec.ts`.
