# A Lesson pull request merges once every Lesson has an answer

Ticket #1048, ADR-0018 decision 5 (decided by the Project Manager on 8 Dec 2026), within ADR-0016 decision 15's exception for Lesson pull requests.

A Lesson pull request (label `consolidation`) merges by itself once every Lesson in it has the Project Manager's answer in `#web-pm`. Nobody approves it on GitHub from a local window.

## The rule

- Each Lesson is posted in `#web-pm` with **Approve** and **Reject** (`docs/agents/slack/web-pm.md`). A press leaves `chesamel-records`' record on the pull request (#1131, `records.md`; `chesamel-bot`'s copy never counts): `<!-- slack-lesson: <batch> L2 approve -->` (or `reject`). A Reject's record drops that Lesson through consolidation's `answer` job, as `Drop L2` does.
- **Every Lesson has an answer** when each Lesson the body lists has a record from `#web-pm` or is dropped (its heading struck through). `Drop L2` typed on GitHub keeps working and counts as that Lesson's answer. A body listing no Lessons never counts (`everyLessonAnswered()` in `.github/agents/slack-pm.ts`).
- **The `Policy check`** counts the answers as the Project Manager's approval, their list included, when (`lessonsAnswered()` in `.github/policy/lessons.ts`, read by `run.ts` as `lessons`):
  - the pull request is a Lesson pull request: `chesamel-bot`'s, from a `consolidation-` branch, labelled `consolidation`, with its batch mark;
  - every changed file is a Diary entry (`site-agents/<role>/diary/*.md`), a Role's `lessons.md` or `site-agents/company-knowledge.md`, none deleted or renamed;
  - each lessons file differs from the merge base only by this batch's Lesson blocks (`<!-- lesson <batch> L2 -->` … `<!-- /lesson -->`), the "No Lessons yet." sentence they replace and, for Company Knowledge, the "Lessons for every Role" heading when the batch added it;
  - every Lesson the body lists has an answer, and every Lesson still in the files has an Approve.
- **Answers count across heads.** The records name no commit, so a Reject's drop commit needs no fresh press for the other Lessons. Until that drop is pushed, the rejected Lesson is still in the files, so the check waits.
- **Anything else waits for the Project Manager as before**: another file in the pull request, or a lessons file changed beyond its Lessons. The `risky-path` wait then says why the answers didn't count.
- Never cleared by the answers: production-red and AI attribution.
- Passing this way, the check's title is "Passed: every Lesson has the Project Manager's answer in #web-pm (#1048)".

## Auto-merge

The job that records the last answer turns on auto-merge (squash) (`turnOnLessonAutoMerge()` in `.github/agents/lesson-auto-merge.ts`):

- the `slack` job, after the press that leaves every Lesson answered (`lessonPress()` in `slack-pm-receive.ts`). It also runs the `Policy check` again, as an Approve on a pull request does;
- consolidation's `answer` job, after a drop (a Reject's record, or `Drop L2` typed on GitHub) that leaves every Lesson answered (`drops()` in `consolidation-pr.ts`). Its push runs the `Policy check` on the new head.

Auto-merge only waits for the required checks, so a Reject's drop not yet pushed, or any other change, keeps it from merging. Already on, nothing is done. If GitHub refuses because every required check is already green, it is squash-merged, pinned to the head it read. Any other refusal comments, @mentioning the Project Manager, and never fails the job.

The Project Manager's GitHub approval keeps working too (`approval()` in `consolidation-pr.ts`, Q97).

## Not changed here

- How Lessons are written (Consolidation itself).
- `.github/CODEOWNERS` and GitHub's code-owner rule stay until tickets #1049 and #1050. Until then GitHub still asks for the code-owner review on `site-agents/**`, so a Lesson pull request with auto-merge on still waits for it.

Tests: `tests/site-agents-lesson-auto-merge.spec.ts`, and the Lesson tests in `tests/site-agents-slack-pm.spec.ts`.
