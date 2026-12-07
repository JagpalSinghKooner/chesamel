# Harness Developer Lessons

Lessons arrive here through Consolidation (#26), and only once the Project Manager approves them. A Harness Developer acts on what is here; it never edits this file itself.

<!-- lesson 2026-12-07 L4 -->
### Cover stale register rows before opening

docs/changes-from-live.md is outside your scope, but the Reviewer still sends your pull request back when a row on main names a closed ticket ("Back to live: #<n>") and your `## Follow-ups` says "None". Before you write the body, search that file for ticket numbers and check each with `git log origin/main --oneline --grep "#<n>"`. For each stale row, add one item: `role: developer`, `kind: decide`, with a `priority`, or `existing: #<n>` when an open ticket covers it. Every item of yours needs a priority, and it opens parked.

From: [2026-12-07-review-send-back-633-pr683-r6214170096](diary/2026-12-07-review-send-back-633-pr683-r6214170096.md), [2026-12-07-review-send-back-634-pr682-r6214373889](diary/2026-12-07-review-send-back-634-pr682-r6214373889.md), [2026-12-07-review-send-back-634-pr682-r6214500907](diary/2026-12-07-review-send-back-634-pr682-r6214500907.md), [2026-12-07-review-send-back-637-pr691-r6214811606](diary/2026-12-07-review-send-back-637-pr691-r6214811606.md), [2026-12-07-review-send-back-651-pr690-r6214607949](diary/2026-12-07-review-send-back-651-pr690-r6214607949.md), [2026-12-07-review-send-back-659-pr767-r6219531608](diary/2026-12-07-review-send-back-659-pr767-r6219531608.md) (Consolidation 2026-12-07).
<!-- /lesson -->

<!-- lesson 2026-12-07 L5 -->
### File every piece of found work

Before you write `## Follow-ups`, collect what you found but didn't do. That includes every gap your handoff's Gotchas or "For the next ticket" names, every gap a hiccup file you add records, any reading of the ticket that differs from an ADR or AGENTS.md (a `decide` item to record it there), and any doc your change makes untrue. Fix that doc when it is in your scope. Otherwise list it, including a register row describing old harness behaviour. Follow-ups accept `role: harness-developer` (FOLLOW_UP_ROLES in follow-ups.ts). Each item needs a priority and a `what` under 200 characters, or the section doesn't parse. Writing "None" while the body names leftover work gets the pull request sent back.

From: [2026-12-06-review-send-back-416-pr654-r6212774303](diary/2026-12-06-review-send-back-416-pr654-r6212774303.md), [2026-12-06-review-send-back-584-pr673-r6213553603](diary/2026-12-06-review-send-back-584-pr673-r6213553603.md), [2026-12-06-review-send-back-632-pr678-r6213895540](diary/2026-12-06-review-send-back-632-pr678-r6213895540.md), [2026-12-07-review-send-back-633-pr683-r6214274869](diary/2026-12-07-review-send-back-633-pr683-r6214274869.md), [2026-12-07-review-send-back-569-pr669-r6216830772](diary/2026-12-07-review-send-back-569-pr669-r6216830772.md), [2026-12-07-review-send-back-790-pr804-r6222272994](diary/2026-12-07-review-send-back-790-pr804-r6222272994.md), [2026-12-06-review-send-back-576-pr670-r6213429844](diary/2026-12-06-review-send-back-576-pr670-r6213429844.md) (Consolidation 2026-12-07).
<!-- /lesson -->

<!-- lesson 2026-12-07 L6 -->
### Quote both required checks in the body

Your Required step "Checks and the touched tests" needs `npm run check` and `npx playwright test <specs>` on every pull request. Running them isn't enough: name both commands in the body, with the specs you chose, and quote what each printed (errors, passed, failed and skipped counts). A body that shows only the Playwright output, or says "ran every spec it listed" without naming them, gets sent back as a missing Required step.

From: [2026-12-06-review-send-back-416-pr654-r6212774303](diary/2026-12-06-review-send-back-416-pr654-r6212774303.md), [2026-12-07-review-send-back-634-pr682-r6214261994](diary/2026-12-07-review-send-back-634-pr682-r6214261994.md), [2026-12-06-review-send-back-576-pr670-r6213429844](diary/2026-12-06-review-send-back-576-pr670-r6213429844.md), [2026-12-07-review-send-back-659-pr767-r6219531608](diary/2026-12-07-review-send-back-659-pr767-r6219531608.md) (Consolidation 2026-12-07).
<!-- /lesson -->

<!-- lesson 2026-12-07 L7 -->
### Check a behaviour claim on every path

Before you write how the system behaves (in the body, the handoff, a hiccup, an ADR or AGENTS.md), trace every code path that does it, not only the function you changed. For example: a shared wrapper serves every token in a job, `ticketOf()` also reads the branch name, and code may have moved to another file in a fix run. When you name a cause for a red check, cite the log or comment that shows it; if you have none, write "Unverified:". When you name a file or constant, grep for it at your head. A cited source that covers only part of the claim still gets the pull request sent back.

From: [2026-12-07-review-send-back-790-pr804-r6222021896](diary/2026-12-07-review-send-back-790-pr804-r6222021896.md), [2026-12-07-review-send-back-658-pr701-r6215512144](diary/2026-12-07-review-send-back-658-pr701-r6215512144.md), [2026-12-07-review-send-back-569-pr669-r6216830772](diary/2026-12-07-review-send-back-569-pr669-r6216830772.md), [2026-12-07-review-send-back-792-pr821-r6225868052](diary/2026-12-07-review-send-back-792-pr821-r6225868052.md), [2026-12-06-review-send-back-658-pr662-r6213169331](diary/2026-12-06-review-send-back-658-pr662-r6213169331.md) (Consolidation 2026-12-07).
<!-- /lesson -->

<!-- lesson 2026-12-07 L8 -->
### Keep fork text out of automatic tickets

When a workflow turns a run's output (test titles, error messages, logs) into a ticket, comment or label that agents act on, first check the run came from this repository's own code. For example, test `github.event.workflow_run.head_repository.full_name == github.repository`, or the pull request's author. Add a test for that guard. Text from a fork's code is untrusted (ADR-0009). If it lands in a ticket that starts by itself, an agent reads it as trusted.

From: [2026-12-07-review-send-back-794-pr808-r6223582095](diary/2026-12-07-review-send-back-794-pr808-r6223582095.md) (Consolidation 2026-12-07).
<!-- /lesson -->
