# Developer Lessons

Lessons arrive here through Consolidation (#26), and only once the Project Manager approves them. A Developer acts on what is here; it never edits this file itself.

<!-- lesson 2026-12-02 L1 -->
### Check every criterion, comments included

Before you open the pull request, list every acceptance criterion and settled decision in the ticket, including any that a later trusted comment added or changed. Then check each one against your diff. Read the comments as part of the ticket: a criterion added after the ticket was written counts just as much as one in its body. In the pull request body, say how each criterion is met, and add a test where the ticket asks for a rule. A criterion that is missed or never mentioned gets the pull request sent back.

From: [2026-12-02-review-send-back-158-pr161-r6142456358](diary/2026-12-02-review-send-back-158-pr161-r6142456358.md) (Consolidation 2026-12-02).
<!-- /lesson -->

<!-- lesson 2026-12-05 L1 -->
### Bring the body up to date after merging main

In mode fix, after `git merge origin/main`, check every line of the pull request body against the merged head before you push: the measurement table's classes and tokens, the Register section's quoted rows, each Handoff claim and each Follow-ups item. Main may have renamed what you built, settled a difference you list as left over, or removed a row you cite (`git log <old head>..HEAD -- <file>` and a `grep` on the head show it). Rewrite anything that no longer matches the code or the register at the head, and drop leftovers main already did. A body that describes the branch before the merge gets sent back even when the code is right.

From: [2026-12-04-review-send-back-231-pr304-r6195762207](diary/2026-12-04-review-send-back-231-pr304-r6195762207.md), [2026-12-05-review-send-back-369-pr397-r6199606857](diary/2026-12-05-review-send-back-369-pr397-r6199606857.md), [2026-12-05-review-send-back-383-pr403-r6199235526](diary/2026-12-05-review-send-back-383-pr403-r6199235526.md), [2026-12-05-review-send-back-383-pr403-r6199397688](diary/2026-12-05-review-send-back-383-pr403-r6199397688.md) (Consolidation 2026-12-05).
<!-- /lesson -->

<!-- lesson 2026-12-05 L2 -->
### Measure every row on the Preview first

Before you mark a row "matches" or write that only the listed differences remain, measure it on your own build (`measure.mjs --ours`, or on the Preview) beside live. Cover every item the ticket or Design Brief lists, not only the ones you changed on purpose. Also cover every other page or variant that uses a shared Component you changed, and any position your layout change moves. Give each one a row in the table. An item you didn't build is a follow-up, never a "matches", unless it differs from live in size only, which is no follow-up (ADR-0015). Your claim has to say what the command you cite actually printed.

From: [2026-12-02-review-send-back-85-pr208-r6158518553](diary/2026-12-02-review-send-back-85-pr208-r6158518553.md), [2026-12-02-review-send-back-85-pr208-r6159380717](diary/2026-12-02-review-send-back-85-pr208-r6159380717.md), [2026-12-03-review-send-back-87-pr275-r6177187741](diary/2026-12-03-review-send-back-87-pr275-r6177187741.md), [2026-12-04-review-send-back-231-pr304-r6194978724](diary/2026-12-04-review-send-back-231-pr304-r6194978724.md) (Consolidation 2026-12-05).
<!-- /lesson -->

<!-- lesson 2026-12-05 L3 -->
### Look for an existing ticket before a follow-up

Before you add a `## Follow-ups` item, check whether the work is already covered. First, `grep` main's `docs/changes-from-live.md` for the difference: if a row already gives it to a ticket, use `existing: #<n>` or leave the item out. Second, `git branch -r`: an open sibling ticket shows as an `origin/<n>-slug` branch. Third, look at the Design Brief's own `### Follow-ups`, which open as tickets before you start. Fourth, check main's code and register: if main already did the work, drop the item. An item without `existing:` for covered work opens a duplicate ticket. An item for work already done posts false work on a ticket.

From: [2026-12-04-review-send-back-369-pr397-r6198495451](diary/2026-12-04-review-send-back-369-pr397-r6198495451.md), [2026-12-03-review-send-back-229-pr305-r6178494942](diary/2026-12-03-review-send-back-229-pr305-r6178494942.md), [2026-12-04-review-send-back-229-pr305-r6194957761](diary/2026-12-04-review-send-back-229-pr305-r6194957761.md), [2026-12-05-review-send-back-383-pr403-r6199235526](diary/2026-12-05-review-send-back-383-pr403-r6199235526.md) (Consolidation 2026-12-05).
<!-- /lesson -->

<!-- lesson 2026-12-05 L4 -->
### Rewrite the Status of any register row you edit

When you change a row in `docs/changes-from-live.md`, rewrite its Status cell for the state after your merge, not only its description. Remove wording that a merge has made untrue, such as "opens from #n's follow-ups when #n merges" once #n has merged. Name the open ticket, or the follow-up item in this pull request, that carries each difference still listed. A row you leave "Status unclear" with leftover work and `## Follow-ups: None` gets sent back.

From: [2026-12-04-review-send-back-359-pr382-r6197890876](diary/2026-12-04-review-send-back-359-pr382-r6197890876.md), [2026-12-05-review-send-back-384-pr406-r6198847977](diary/2026-12-05-review-send-back-384-pr406-r6198847977.md), [2026-12-04-review-send-back-340-pr343-r6196197695](diary/2026-12-04-review-send-back-340-pr343-r6196197695.md), [2026-12-04-review-send-back-370-pr401-r6198511364](diary/2026-12-04-review-send-back-370-pr401-r6198511364.md), [2026-12-05-review-send-back-383-pr403-r6198948402](diary/2026-12-05-review-send-back-383-pr403-r6198948402.md) (Consolidation 2026-12-05).
<!-- /lesson -->

<!-- lesson 2026-12-05 L5 -->
### Keep Follow-ups machine-readable

The `## Follow-ups` section is read by a script, so it must be exactly the word "None" on its own line or one bullet per item, with nothing else. Put any explanation (why an item was dropped, what is unverified) in the Handoff or the body above the section, never after "None". Keep each item's `what` under 200 characters, because it becomes a ticket title. Move detail into `where` or `source`, or split the item into two. A section that doesn't parse opens nothing at merge and gets sent back.

From: [2026-12-05-review-send-back-369-pr397-r6198691453](diary/2026-12-05-review-send-back-369-pr397-r6198691453.md), [2026-12-05-review-send-back-383-pr403-r6198948402](diary/2026-12-05-review-send-back-383-pr403-r6198948402.md), [2026-12-03-review-send-back-87-pr275-r6177579744](diary/2026-12-03-review-send-back-87-pr275-r6177579744.md) (Consolidation 2026-12-05).
<!-- /lesson -->

<!-- lesson 2026-12-05 L6 -->
### Fix your own flaky test before opening

A new test that checks structure (beside or stacked) or runs axe on a page with scroll-revealed Sections must not catch them mid-animation. Set `reducedMotion: 'reduce'` before loading the page, or wait for the Section's `data-in-view`. Read related boxes in one `evaluate` so they come from the same frame. If your own repeat runs (`--repeat-each`) show the test failing even sometimes, fix it in this pull request. Logging it as a hiccup is not enough, because it can turn `Build and test` red at random.

From: [2026-12-04-review-send-back-369-pr397-r6198495451](diary/2026-12-04-review-send-back-369-pr397-r6198495451.md) (Consolidation 2026-12-05).
<!-- /lesson -->

<!-- lesson 2026-12-05 L7 -->
### Run the check before writing Unverified

"Unverified:" is only for a claim your run's commands cannot check. When the ticket or Design Brief tells you to check something (for example, whether live's photos are cut-outs), or a measuring script or `git` can answer it, run the check and cite what it printed. If found work depends on the answer, add the follow-up the answer calls for. Leaving it "Unverified" and listing no follow-up gets sent back.

From: [2026-12-04-review-send-back-289-pr390-r6198218308](diary/2026-12-04-review-send-back-289-pr390-r6198218308.md), [2026-12-05-review-send-back-383-pr403-r6198948402](diary/2026-12-05-review-send-back-383-pr403-r6198948402.md) (Consolidation 2026-12-05).
<!-- /lesson -->

<!-- lesson 2026-12-06 L1 -->
### Sweep for found work before Follow-ups

Before you write `## Follow-ups`, collect every piece of work you found but didn't do. Include any gap you measured that still differs from live in content, colour, interaction or structure (never a size alone, ADR-0015), anything your handoff's "For the next ticket" names, and every register row you leave with leftover work or "Status unclear". Include new evidence that bears on an open question too, using `existing: #<n>` for its ticket. Also include any doc your change makes untrue, such as `docs/agents/handoff.md` or a register row describing the old behaviour. Fix that doc in this pull request when it is in your scope, and list it otherwise. Each item gets a Follow-ups line. When the list is at its cap of 5, merge the item into the closest one. Writing "None" while the body names leftover work gets the pull request sent back.

From: [2026-12-05-review-send-back-297-pr467-r6206694947](diary/2026-12-05-review-send-back-297-pr467-r6206694947.md), [2026-12-05-review-send-back-411-pr427-r6206451903](diary/2026-12-05-review-send-back-411-pr427-r6206451903.md), [2026-12-06-review-send-back-454-pr518-r6208113876](diary/2026-12-06-review-send-back-454-pr518-r6208113876.md), [2026-12-06-review-send-back-493-pr558-r6208962498](diary/2026-12-06-review-send-back-493-pr558-r6208962498.md) (Consolidation 2026-12-06).
<!-- /lesson -->

<!-- lesson 2026-12-06 L2 -->
### Check the body against the final diff

Before you push, read the pull request body, the handoff and any hiccup file you added against `git diff origin/main...HEAD`. Check every token, class, file and value they name. Write the token you actually changed, not the one the ticket named, and the sum the code actually uses. The Project Manager approves token and rule changes from the body, so a body that describes a different edit gets sent back even when the code is right. Give every new register row exactly the table's five cells, with no extra pipe inside a cell. Write each measured value the same way in the table, the register and the hiccup.

From: [2026-12-05-review-send-back-408-pr428-r6206296854](diary/2026-12-05-review-send-back-408-pr428-r6206296854.md), [2026-12-05-review-send-back-296-pr461-r6206688980](diary/2026-12-05-review-send-back-296-pr461-r6206688980.md) (Consolidation 2026-12-06).
<!-- /lesson -->

<!-- lesson 2026-12-07 L2 -->
### Cover stale register rows before opening

Before you open or update a pull request, look for register rows on main that name a ticket already done, even rows you never touched. Search docs/changes-from-live.md for "Back to live: #" and other ticket numbers, and check each one with `git log origin/main --oneline --grep "#<n>"` and the ticket list in your context file. The Reviewer counts every row at your head that names a closed ticket as found work. For each one, fix the row if it is in your scope and the answer is clear. Otherwise add one `## Follow-ups` item for it (kind `decide`, or `existing: #<n>` when an open ticket already covers it). Writing "None" while such a row is there gets the pull request sent back.

From: [2026-12-07-review-send-back-602-pr769-r6219677492](diary/2026-12-07-review-send-back-602-pr769-r6219677492.md), [2026-12-07-review-send-back-624-pr766-r6219396878](diary/2026-12-07-review-send-back-624-pr766-r6219396878.md), [2026-12-07-review-send-back-626-pr770-r6219979231](diary/2026-12-07-review-send-back-626-pr770-r6219979231.md), [2026-12-07-review-send-back-644-pr778-r6220444558](diary/2026-12-07-review-send-back-644-pr778-r6220444558.md), [2026-12-07-review-send-back-667-pr696-r6215109410](diary/2026-12-07-review-send-back-667-pr696-r6215109410.md), [2026-12-07-review-send-back-668-pr695-r6215105743](diary/2026-12-07-review-send-back-668-pr695-r6215105743.md), [2026-12-07-review-send-back-698-pr781-r6220725616](diary/2026-12-07-review-send-back-698-pr781-r6220725616.md), [2026-12-07-review-send-back-706-pr784-r6221022756](diary/2026-12-07-review-send-back-706-pr784-r6221022756.md), [2026-12-07-review-send-back-707-pr788-r6221306190](diary/2026-12-07-review-send-back-707-pr788-r6221306190.md), [2026-12-07-review-send-back-752-pr795-r6221398431](diary/2026-12-07-review-send-back-752-pr795-r6221398431.md) (Consolidation 2026-12-07).
<!-- /lesson -->

<!-- lesson 2026-12-07 L3 -->
### Keep follow-up items honest

Check each `## Follow-ups` item before you push. An `existing: #<n>` must name a ticket that is still open. If that ticket closed, its work is lost: remove `existing:` so a new ticket opens, or point it at an open one. Do the same for any register row or handoff line that names that ticket. Use `kind: copy-live` only when the work copies something from live. Fixing a race, a flaky test or a rule doesn't copy live, so it is `decide`, because a `copy-live` item starts by itself without asking the Project Manager.

From: [2026-12-07-review-send-back-667-pr696-r6215296844](diary/2026-12-07-review-send-back-667-pr696-r6215296844.md), [2026-12-07-review-send-back-667-pr696-r6215380534](diary/2026-12-07-review-send-back-667-pr696-r6215380534.md), [2026-12-07-review-send-back-555-pr708-r6215865514](diary/2026-12-07-review-send-back-555-pr708-r6215865514.md) (Consolidation 2026-12-07).
<!-- /lesson -->
