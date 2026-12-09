# Where a Slack record's trust comes from

Ticket #1131. The Project Manager decided it on 9 Dec 2026: "Security is important".

A press in Slack leaves a record on GitHub, and a check or a job later acts on it. Every Role and every model job posts as `chesamel-bot`. So a record is trusted only when it was written by a sixth GitHub App, `chesamel-records`. No Role holds that App.

## Who holds the key

- `chesamel-records` has Issues and Pull requests write, and Metadata read. Its key is the secret pair `CHESAMEL_RECORDS_APP_ID` and `CHESAMEL_RECORDS_PRIVATE_KEY` in the `agents` environment, which only `main` may use.
- One step reads the key: the `records` step of `dispatcher.yml`'s `slack` job (`RECORDS_TOKENS` in `.github/agents/apps.ts`).
- That job runs only on a Slack event that the Worker checked with Slack's signature and sent as `chesamel-slack`. It runs no model.
- The step hands the token only to `slack-receive.ts`, as `RECORDS_TOKEN`. `postRecord()` in `.github/agents/slack-records.ts` posts with it, and it posts records only.
- There is no fallback to `chesamel-bot`. Without the secrets, a press records nothing and the `slack` job fails, saying so.

## The records, and who reads them

Each reader trusts only `RECORDS_LOGIN` (`chesamel-records[bot]`, in `.github/policy/slack-approved.ts` and its copy in `.github/agents`). A copy posted as `chesamel-bot` or anyone else never counts.

| Record | First line | Unlocks | Readers |
| --- | --- | --- | --- |
| A Requester's Approve (#950, a stand-in's too, #953) | `<!-- slack-approved: <sha> -->` | the merge of a Slack request's pull request | `Policy check` (`approvedBy()`), `slack-receive.ts`, the Preview reminder (`previewDue()`) |
| The Project Manager's Approve (#951, #865, #1046, an undo's #970) | `<!-- slack-approved-pm: <sha> -->` | the merge, their list (`PM_ONLY_PATHS`) included | `Policy check` (`pmApprovedBy()`), `slack-receive.ts`, `slack-undo-run.ts`, the status issue |
| A Lesson answer (#865, #1048) | `<!-- slack-lesson: <batch> L2 approve -->` (or `reject`) | a Lesson pull request's merge; a Reject drops that Lesson | `Policy check` (`lessonsAnswered()` in `.github/policy/lessons.ts`), `slack-pm-receive.ts`, consolidation's `answer` job (its `if:` and `consolidation-pr.ts`) |
| A Needs changes press (#952, #974) | `<!-- slack: needs-changes #<pr> <sha> -->` | the count that sends a request to the Project Manager, and their restart taking `needs-human` off its pull requests | `slack-receive.ts`, `restart()` in `dispatch.ts`, the progress reply (`slack-progress.ts`) |
| The Requester's Needs changes reply (#952) | `<!-- slack-needs-changes: <sha> -->` | a fix run's input, a Diary entry, "already gone back" | `context.ts` (`slackFixInput()`), `diary.yml` and `diary-run.ts`, `slack-receive.ts`, `previewDue()` |

## Why a copied record never counts

- An Approve or a Needs changes record names the head commit it is for. A later push has another head, so the record no longer matches.
- A record lives on the pull request or request the press named, and `chesamel-records` writes nowhere else. Text copied onto another pull request is written by whoever copied it, so it never counts.
- A Lesson answer names its batch, and each Lesson pull request has its own batch.

## Checked, and not moved

These `slack-*` markers and Slack actions were checked. None of them is a person's press that a Role could forge to loosen a check, so they stay as they were.

- **The undo request** (#970). The undo ticket's first line, `<!-- slack-undo: … -->`, only adds the wait for the Project Manager's Approve. The `slack` job opens that ticket itself, and no Role's commands can open an issue. Its approval is the `slack-approved-pm` record above. `<!-- slack-undo-ticket: <n> -->` and `<!-- slack-undone: <sha> -->` only point to a ticket or stop a repeated message.
- **Pause, resume and close** (#1047). They leave no record that is read back. The `slack` job opens or closes the issue itself. A `paused` issue only stops work.
- **Restarts** (`slack-restart`, `slack-pm-restart`, `slack-check`). These are `repository_dispatch` kinds, not comments. The dispatcher takes them only from `chesamel-bot`, and no Role's commands can send one.
- **`<!-- slack-change: <kind> -->`**, a Role ticket's first line (#951). It only adds waits, and an unreadable one waits for the Project Manager.
- **`<!-- slack-live: <sha> -->`** (#953). It only stops "It's live" being posted twice.
- **The Preview and its reminder**: `<!-- slack-preview: <sha> -->` (the Coordinator's apply job) and `<!-- slack-preview-reminded: <sha> -->` (the `slack-due` jobs). A press still needs a real button in Slack. But the reminder record lets a stand-in press, and both records are written outside the `slack` job. So they stay `chesamel-bot`'s until the Project Manager decides; a follow-up asks.
- **The `slack-request` issue and its `slack-intake-state`**. The intake and the chain rule trust them because `chesamel-bot` wrote the issue. The Coordinator's apply job also edits that body. A follow-up asks whether they move too.

## Records made before #1131

Records on open pull requests made before this change were posted as `chesamel-bot`, so they no longer count. The Project Manager, or the Requester, presses Approve again where one is needed. A Lesson pull request already open needs its Lessons answered again.

Tests: `tests/site-agents-slack-records.spec.ts`.
