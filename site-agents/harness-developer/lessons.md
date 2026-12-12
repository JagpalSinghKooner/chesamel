# Harness Developer Lessons

Lessons arrive here through Consolidation (#26), and only once the Project Manager approves them. A Harness Developer acts on what is here; it never edits this file itself.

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

<!-- lesson 2026-12-08 L2 -->
### Make every Follow-ups item buildable

Before you push, read each `## Follow-ups` item as the script and the next Role will read it. No field may hold a `|` character, because it splits the fields and the item opens nothing. Write "or" instead. Its `where` must be inside the scope of the Role it names (`site-agents/scopes.json`). The Harness Developer never writes `docs/adr/**` or `GLOSSARY.md`, so a ticket asking for that would stop at once. Work only the Decider or the Project Manager can do goes in `## For the Project Manager` or the handoff, not in Follow-ups.

From: [2026-12-07-review-send-back-869-pr881-r6229443012](diary/2026-12-07-review-send-back-869-pr881-r6229443012.md), [2026-12-08-review-send-back-953-pr975-r6240121816](diary/2026-12-08-review-send-back-953-pr975-r6240121816.md), [2026-12-08-pm-comment-953-c7517016070](diary/2026-12-08-pm-comment-953-c7517016070.md) (Consolidation 2026-12-08).
<!-- /lesson -->

<!-- lesson 2026-12-08 L3 -->
### Build every settled answer, order included

Before you build, list every Settled decision and every answer the Project Manager gave in the comments. Check each one against your diff before you push. That includes what a reply must say to a person (for example "the thread says why") and any order ("built after #962"). When an answer says to build after another ticket, check that ticket has merged (`git log origin/main --oneline --grep='#<n>'`). If it hasn't, stop with `needs-info` rather than build first. Arguing that a textual merge would be clean doesn't meet an order the Project Manager set.

From: [2026-12-08-review-send-back-920-pr926-r6235210243](diary/2026-12-08-review-send-back-920-pr926-r6235210243.md), [2026-12-08-review-send-back-927-pr997-r6243631370](diary/2026-12-08-review-send-back-927-pr997-r6243631370.md) (Consolidation 2026-12-08).
<!-- /lesson -->

<!-- lesson 2026-12-08 L4 -->
### Name any step past a settled answer

When your code does more than a settled answer's literal words allow, say so in the handoff's Settled during work and in `## For the Project Manager`. That covers a restart path for more people, auto-merge in a new case, or a button allowed at a new time. Name the answer it widens and why the ticket needs it. The Project Manager approves from the body, so a widening that isn't named is approved unseen. One that is named can be confirmed or refused in a sentence.

From: [2026-12-08-review-send-back-924-pr943-r6237315448](diary/2026-12-08-review-send-back-924-pr943-r6237315448.md), [2026-12-08-pm-comment-924-c7512014226](diary/2026-12-08-pm-comment-924-c7512014226.md), [2026-12-08-review-send-back-1008-pr1013-r6245943900](diary/2026-12-08-review-send-back-1008-pr1013-r6245943900.md), [2026-12-08-review-send-back-963-pr996-r6245353877](diary/2026-12-08-review-send-back-963-pr996-r6245353877.md) (Consolidation 2026-12-08).
<!-- /lesson -->

<!-- lesson 2026-12-08 L5 -->
### Keep the Project Manager section to three sentences

Before you push, count the sentences in `## For the Project Manager`. Write one sentence on what changes for them, one on anything they must do by hand, and one on what could go wrong. Merge or cut the rest. Case-by-case detail (each stage, each channel, each reading) goes in the handoff, not here. Six or seven short sentences still get the pull request sent back.

From: [2026-12-08-review-send-back-924-pr943-r6237315448](diary/2026-12-08-review-send-back-924-pr943-r6237315448.md), [2026-12-08-review-send-back-920-pr926-r6235210243](diary/2026-12-08-review-send-back-920-pr926-r6235210243.md), [2026-12-08-review-send-back-953-pr975-r6240121816](diary/2026-12-08-review-send-back-953-pr975-r6240121816.md) (Consolidation 2026-12-08).
<!-- /lesson -->

<!-- lesson 2026-12-08 L6 -->
### Read your prose-doc diff word by word

After editing `AGENTS.md`, `docs/agents/handoff.md` or any shared doc, read `git diff --word-diff origin/main...HEAD -- <file>`. Check that you added only your new text and that no passage now appears twice. Then grep those docs for sentences stating the rule your change ends (for example "until the reminder") and rewrite each one. When you merge main, move or update any paragraph main added that your ticket covers. A doc every Role loads must describe the system once and as it now is.

From: [2026-12-08-review-send-back-963-pr996-r6245353877](diary/2026-12-08-review-send-back-963-pr996-r6245353877.md), [2026-12-08-review-send-back-963-pr996-r6246094113](diary/2026-12-08-review-send-back-963-pr996-r6246094113.md), [2026-12-08-review-send-back-1008-pr1013-r6245943900](diary/2026-12-08-review-send-back-1008-pr1013-r6245943900.md) (Consolidation 2026-12-08).
<!-- /lesson -->

<!-- lesson 2026-12-08 L7 -->
### Make sure a test loads what you changed

A spec that reads a script's source as text passes even when the script can't load. A duplicate import is a SyntaxError that stops a whole workflow job. For every `.github/agents/` script you change, make sure a spec you run imports it. If none does, add one. A test that guards a limit must fail on the change it guards against. Set its threshold to today's value, not a looser one, so any growth fails.

From: [2026-12-08-review-send-back-966-pr993-r6244238952](diary/2026-12-08-review-send-back-966-pr993-r6244238952.md), [2026-12-08-review-send-back-1008-pr1013-r6245943900](diary/2026-12-08-review-send-back-1008-pr1013-r6245943900.md) (Consolidation 2026-12-08).
<!-- /lesson -->

<!-- lesson 2026-12-09 L4 -->
### Record an answer that came during the work

Never choose against a Settled decision on your own. Stop with `needs-info` and ask, then build what the answer says. Before every push, re-read the ticket's newest comments. When the Project Manager has answered a question since you last looked, do three things. Write the answer, with a link, into Settled during work. Update the body and any doc that still says a decision is pending. Remove any Follow-ups item that asks what is now settled, or point it at the ticket the answer named with `existing:`. A body that reads as if the answer never came gets sent back.

From: [2026-12-09-review-send-back-1131-pr1196-r6268385686](diary/2026-12-09-review-send-back-1131-pr1196-r6268385686.md), [2026-12-09-review-send-back-1131-pr1196-r6268099041](diary/2026-12-09-review-send-back-1131-pr1196-r6268099041.md) (Consolidation 2026-12-09).
<!-- /lesson -->

<!-- lesson 2026-12-09 L5 -->
### Check an ADR decision number before citing it

Before you cite "ADR-<n> decision <m>" anywhere (a doc, a code comment, a spec header or text the bot posts), open that ADR and check that decision m is the one you mean. Copy the number from the ADR itself, never from the ticket or from memory. A wrong number spreads to every place you pasted it, including issues the bot posts in public.

From: [2026-12-09-review-send-back-1047-pr1105-r6255793762](diary/2026-12-09-review-send-back-1047-pr1105-r6255793762.md) (Consolidation 2026-12-09).
<!-- /lesson -->

<!-- lesson 2026-12-10 L2 -->
### Search for an old fact in every wording

When a ticket says no doc may still state an old fact (for example the Harness lane holding 1 slot), one search string is not enough. Grep for every way the fact can be written: the number as a digit and as a word, the noun before and after it ("1 slot", "1 Harness", "3 Site and 1"), and the name of the thing changed. Search AGENTS.md, GLOSSARY.md, docs/agents/** and code comments. Fix each hit inside your scope. Name the rest in a Follow-ups item or in `## For the Project Manager`. Never write in the handoff that a search found nothing unless you name every pattern you searched for.

From: [2026-12-10-review-send-back-1250-pr1252-r6280494933](diary/2026-12-10-review-send-back-1250-pr1252-r6280494933.md), [2026-12-10-review-send-back-1250-pr1252-r6281159969](diary/2026-12-10-review-send-back-1250-pr1252-r6281159969.md) (Consolidation 2026-12-10).
<!-- /lesson -->

<!-- lesson 2026-12-10 L3 -->
### Test a guard's failure and look-alike cases

When you add a job or a step that keeps something safe (a re-run, a hold, a label coming off), check two things before you push. First, what happens when the job before it fails. A job with `needs:` on a job that can fail is skipped, so the safety step never runs. Use `if: ${{ !cancelled() && ... }}` and pin it with a test. Second, what other state looks the same as the case you handle. For example, a pull request that is no longer open may have merged or may have closed unmerged. Tell them apart in code and add a test for the look-alike.

From: [2026-12-10-review-send-back-1165-pr1242-r6277555527](diary/2026-12-10-review-send-back-1165-pr1242-r6277555527.md), [2026-12-10-review-send-back-1225-pr1246-r6280162233](diary/2026-12-10-review-send-back-1225-pr1246-r6280162233.md) (Consolidation 2026-12-10).
<!-- /lesson -->
