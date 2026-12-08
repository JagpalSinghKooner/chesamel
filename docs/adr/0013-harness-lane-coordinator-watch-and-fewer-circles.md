# A Harness Developer on GitHub Actions, the Coordinator watches the queue, and five rules stop the circles

Decided by the Project Manager on 6 Dec 2026 in a grilling window (session chesamel-36), Q1 to Q25, parent ticket #627. Q4, Q9 and Q22 were one-off cleanups, not rules: closing #433, #460, #464 and #465 (merged) and #620, #621, #622 and #551 (duplicates of the settled #417, #416, #419 and #539), and merging #590 into #604. Amends ADR-0009 decision 26 (no Workflows permission on Actions) and ADR-0011 decisions 2, 4, 5 and 6 (two local roles, the bootstrap exception, the Keychain and the Builder loop).

Amended by ADR-0017 (8 Dec 2026): Q3's one local window may also build tickets in parallel, each in its own subagent and worktree; GitHub's lanes and Roles are unchanged.

## Why

The Project Manager: "we have been working locally to build out the engine but it only builds and works if i am here unlike the site workers. also every ticket gives another and we have come to a point where we have multiple windows open and become lost. so many tickets become old or duplicate work", and "there needs to be an agent or orchestrator whos looking after the tickets and making sure they are running. when something halts or breaks nothing is reasigning or assigning tickets."

Facts checked on 6 Dec:

- Gate tickets were built only by local windows, which need the Project Manager's Keychain (workflow pushes), approval and Chrome (merges). `ListAgents` showed three Chesamel windows live at once on 6 Dec (chesamel-36, chesamel-da, chesamel-ec).
- Tickets stayed open after their work merged (#433, #460, #464, #465: `git log --oneline main` shows #443, #462, #469, #559), and a Builder could have built them again.
- Consolidation re-raised causes the Project Manager had already settled (#620, #621 and #622 against #416, #417 and #419), because it only checks which hiccups earlier tickets cite.
- 141 tickets so far were follow-ups (`gh issue list --state all --limit 400`, titles containing "follow-up from", 6 Dec). Parity follow-ups chain ("1px finds 1px"): #590, #604 and #503 were three header tickets from 1024px in two days.
- The dispatcher starts tickets only when an event happens. Nothing notices a stall, retries it, or cleans up.
- Local windows and the Site Agents share one Claude subscription (`claude_code_oauth_token`), so local windows add no capacity. Actions minutes are free on this public repository, and each App has its own 5,000 GitHub calls an hour (ADR-0012).

## Decisions

1. **Harness Developer (Q1, Q15).** A Role on GitHub Actions (`role:harness-developer`, #630) builds gate tickets. **Amended by ADR-0014 (6 Dec 2026): a green `Agent review` now clears its pull requests except the guardrails.** As first decided, every pull request it opened waited for the Project Manager's approval, whatever it changed. It never writes `docs/adr/**` or `GLOSSARY.md`, which hold the Project Manager's decisions. Not called "Engine": that clashes with "the engine" (the workflows) and the Marketing Engine Pillar.
2. **Workflow pushes from Actions (Q8, Q23, Q25).** `chesamel-maintainer`'s key is copied into the `agents` environment (the Mac keeps its copy, on "always ask", Q25), usable from `main` only, and only the Harness Developer's push step mints it. `chesamel-bot` keeps no Workflows permission. A test fails any other workflow that names those secrets, and the push step stops if `agents` ever allows a branch other than `main`.
3. **Two lanes (Q7).** The Site lane keeps 3 slots for every other Role; the Harness lane has 1 slot (#631).
4. **Priority (Q2, Q13).** `priority:high`, `priority:medium` and `priority:low`. The frontier starts high, then medium, then low, lowest number first inside each; no label counts as medium (#631).
5. **Coordinator `watch` (Q5, Q6, Q16).** A third Coordinator mode looks after the queue, on events only, never on a schedule (#265). On its own it restarts a stalled `in-progress` ticket (no Role run for 2 hours) **once**, and a second stall adds `needs-human`. It closes tickets whose pull request merged, and closes duplicates in favour of the ticket holding the Project Manager's answers. It suggests priorities for `needs-triage` tickets and gives gate tickets `role:harness-developer`. It never answers `needs-info`, clears `needs-human`, settles an open choice or edits a Settled decision. A `paused` issue stops anything new from starting (#595): fix rounds, rebases and Coordinator runs on open work still finish while paused, and a Project Manager restart waits for the resume, then runs (recorded 7 Dec 2026, #679). Built in #632.
6. **Stale tickets (Q6, Q10, Q11).** After each merge a plain script labels `stale` every open ticket naming a changed file. Just before a `stale` ticket starts, the Coordinator refreshes it once against `main`, in its own mode, `refresh`, not part of `watch`: the dispatcher's fill starts it in place of the ticket's Role, and it holds that ticket's slot while it runs (recorded 7 Dec 2026, #686). It fixes facts only: paths, line numbers, quotes, "already done" (closes it), "now a duplicate" (closes it). A Settled decision `main` now contradicts gets `needs-info`, never an edit (#633).
7. **Parked (Q2, Q24).** A Harness Developer follow-up opens as an issue labelled `parked` with a priority, never in the frontier. `watch` promotes a `priority:high` one to `needs-triage`; medium and low wait for the Project Manager (Q17, #634, #637).
8. **Follow-up depth cap (Q19).** A follow-up three or more deep (counted through the `<!-- follow-up: #n -->` chain) opens `parked`, whatever its Role (#634).
9. **At parity (Q20).** *Replaced by ADR-0015 decision 6 (7 Dec 2026): a size or offset using the standard Tailwind step nearest live's value matches, and structure (order, beside or stacked) is checked relatively, with no px tolerance.* A measured difference from live within 2px of position or size counts as a match; colours and text must be exact. Nothing within the tolerance opens a follow-up or a send-back (#634).
10. **Consolidation adds, not re-raises (Q12).** New hiccups whose cause matches an open ticket are commented onto it (#635).
11. **Circles (Q21).** An area that gets 3 or more tickets in 7 days is a possible circle: `watch` merges them into one ticket labelled `circle` and lists it under "Needs you" (#637).
12. **One dashboard (Q18).** The status issue: "Needs you" by priority, a "Parked" section and "In flight" by lane (#636).
13. **One local window (Q3, Q14).** At most one local window, opened only while the Project Manager is present; it settles, and until #630 merges it also builds. The Harness Developer is the last gate ticket built locally. When it merges, every open `ready-for-human` ticket that is code or docs work becomes `role:harness-developer` + `ready-for-agent`; #20, #21 and #97 are tasks for a person and stay. The `/loop` Builder is retired.

## Considered options

- **Keep local Builders, run less often:** still needs the Project Manager present, and adds no Claude capacity.
- **Workflows permission on `chesamel-bot`:** every Role's token could then push workflow files; rejected for one job holding one key.
- **Parked items as lines in a file:** every item would need a pull request; rejected for `parked` issues, which search, promote and keep history.
- **Refresh every affected ticket after each merge:** many model runs on tickets that go stale again before they start; rejected for a free label plus one refresh at start.

## Consequences

- The Project Manager's part becomes approving Harness Developer pull requests (possible from a phone) and answering "Needs you".
- Harness work and site work no longer starve each other, but both still share one Claude usage limit and its waits (#322).
- The first `watch` runs will merge and close many existing tickets at once.
- Until #630 merges, ADR-0011's claims still apply to the one local window.
