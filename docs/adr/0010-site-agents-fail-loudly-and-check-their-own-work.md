# Site Agents fail loudly, prove their facts and guard production

Amended by ADR-0011 (5 Dec 2026): changing or deleting an existing hiccup file now waits only for a green `Agent review`, not for the Project Manager.

Decided by the Project Manager on 2 Dec 2026 in a Deciding chat (Q102 to Q114, "yes to all" in both rounds). Amends ADR-0009 (the bootstrap list, what waits for the Project Manager, the rule paths), ADR-0008 (when "copy live" ends) and ADR-0003 (Consolidation also reads hiccups).

The Project Manager's words:

> the whole point is being autonomous ... if non-technical people are using this they are expecting work to be done without errors or gaps in the system

After the DNS switch (#21), live chesamel.com is gone and this repo is the website. A Requester can't tell a careful agent from one that quietly skipped a step. So the system has to make gaps loud, back its claims with evidence, and protect production by itself.

## What went wrong (1 and 2 Dec 2026)

- **Silent tool failures.** For days, every Role's screenshot command was refused: `Bash(node scripts/measure-live/:*)` never matches `shots.mjs`, and allow rules never match `BASE=… node …`. The Reviewer and the Coordinator could never measure the Preview. Agents wrote "No visible change" and reviews passed (`docs/agents/hiccups.md`, #137 row; `hiccups/2026-12-01-120-shots-refused.md`; `hiccups/2026-12-01-149-commands-refused.md`). #153 fixed the rules, but `tests/site-agents-measure-live.spec.ts` checks them only on paper, never on the runner.
- **A summarised page.** WebFetch cut live's Who We Are page short (#120). Fixed by `scripts/measure-live/text.mjs`.
- **Hiccups cost auto-merge.** Hiccup files are under `docs/agents/**`, a rule path outside every Role's scope, so an agent pull request that logs one waits for the Project Manager (#152).
- **Broken YAML.** Removing the junk keys that live's broken YAML produced counted as changing "fields on no list" (#152, comment on #120).
- **An unchecked fact spread.** A handoff said live's Founders' bios load only on a click. That reached #153's handoff and #159's description, and briefly blocked #92. It was false. Handoffs and comments aren't reviewed like pull requests.
- **Leftover servers.** Local test runs timed out on ports held by other sessions' servers (`hiccups/2026-12-02-153-stray-servers.md`).
- **What worked:** `Agent review` sent PR #154 back three times, each time for a real defect; the `Policy check` held every rule-path change; and the first Content Writer run (#120, PR #152) merged end to end.

## Decisions

1. **Loud failures (Q102, #171).**
   - If a Role can't do a step its run rules mark **Required** (a refused command, a script error, a Preview that won't load), it stops with `needs-human` and names the step. It never works around it.
   - The Reviewer treats a missing Required step as a send-back, never a note. Examples: screenshots for a visible change, a `## Sources` line for wording.
   - "No visible change" counts only with evidence: a test, or the measured output.
   - It builds on #156, which already reads the refused commands.
2. **A self-test on the real runner (Q103, #172).**
   - A workflow runs every Role's allowed commands on the real runner, through the real model step (the cheapest model).
   - It checks that each command is allowed and does its job, for example that `shots.mjs` writes a picture.
   - It runs after any merge that touches `.github/agents/engine.ts`, `.github/agents/run-*.md`, `.github/workflows/role-*.yml` or `scripts/measure-live/`, and once a week.
   - A failure opens a `needs-human` issue and shows on the status issue (#77).
3. **New hiccup files don't wait for the Project Manager (Q104, #173).**
   - Adding a file under `docs/agents/hiccups/` is inside every pull-request-opening Role's scope and is no longer a rule path.
   - Changing or deleting an existing hiccup file still waits.
   - No agent loads hiccups as instructions, so a wrong one does little harm.
4. **Repeated hiccups become tickets (Q105, #177).**
   - The weekly Consolidation (#26) also reads `docs/agents/hiccups/`.
   - Two or more files with the same cause make it open one ticket, `needs-triage`, citing them, for the Project Manager.
   - It never opens a `ready-for-agent` ticket.
   - Built after #26, so #26's window isn't changed mid-work.
5. **Evidence for facts (Q106, #174).**
   - Every factual claim about live, production or how the system works, made in a handoff or in a comment that changes another ticket, names what it checked (the command and what it printed, or a link), or starts with "Unverified:".
   - The Reviewer checks the `## Handoff` section of agent pull requests and sends back unsourced claims.
   - A Role treats an "Unverified:" claim as something to check, never as settled.
   - Deciding chats and local windows follow the rule too.
6. **A production safety net, built before the trial (Q107, #175; the Cloudflare token is #170).**
   - After every merge to `main`, a short check runs on the production deploy: every page in `tests/pages.ts` loads, shows its heading, and has no console errors.
   - A failure is retried once. If it fails again, the site is rolled back to the last good deploy through Cloudflare's API, and a `production-red` issue is opened with `needs-human` and an @mention of the Project Manager.
   - It needs a Cloudflare API token, kept in the `agents` environment: a human step.
   - The check only covers pages loading, so a flaky test rarely rolls back a good deploy.
   - It also catches two pull requests that each pass on their own but break the site together. "Up to date before merge" is off, so nothing else tests `main` after a merge.
7. **What holds while production is broken (Q110, #175).**
   - While a `production-red` issue is open, the dispatcher starts no tickets, and the `Policy check` holds every pull request that isn't the Project Manager's own, so green pull requests don't auto-merge onto a broken site.
   - Closing the issue lifts the hold, and a step re-runs the held checks.
   - **Changed by #218 (the Project Manager, 2 Dec 2026):** closing the issue is no longer enough. The hold lifts only once no `production-red` issue is open **and** a production check has passed on `main`'s head since the newest one closed. Closed too early, the hold stays and `chesamel-bot` says so on the issue; the next green check lifts it by itself.
8. **After parity, the Requester's words and production are the reference (Q108, #178).**
   - When the last parity ticket closes, ADR-0008's "copy live" (R1) ends. Its R2 to R5 exceptions and the "no hardcoded colour or size" rule stand (sizes as standard Tailwind steps since ADR-0015).
   - From then on, the Requester's words say what should change, and production before and after shows that nothing else did.
   - The Reviewer and the Coordinator compare the Preview with production. A difference nobody asked for is a send-back.
9. **One live snapshot, just before the switch (Q111, #179).** After the content sync (#83) and before the DNS switch (#21), a workflow saves `text.mjs`, `measure.mjs` and screenshots of every page of live to a `live-snapshot` branch, kept out of `main` because of its size. It is the record of how live was.
10. **Every question names its audience (Q109, #176).**
    - **Requester:** wording, intent, which page, which picture. Written in plain words, with no file paths or jargon, and with choices offered where it can.
    - **Project Manager:** the rules, a risky path, Role scope, cost, or a technical choice. When unsure, it goes to the Project Manager.
    - Until Slack, both kinds reach the Project Manager. #18 sends Requester questions to the Slack thread.
    - A Requester's answer that leads to a risky-path change still waits for the Project Manager.
11. **Fixing broken YAML still waits (Q112), accepted knowingly.**
    - Removing keys that broken YAML produced still counts as changing fields on no list, so it waits for the Project Manager.
    - It's rare (one file, #120). Teaching the `Policy check` to tell junk from real fields would need the content schemas, which it can't load without `npm install`, and a wrong guess would let real changes through.
12. **A taken port fails loudly (Q113, #180).** A local test run that finds its port taken fails at once, naming the process using it and suggesting `PORT=<free port>`, instead of timing out.
13. **Order (Q114).**
    - Everything here except the port check is a bootstrap ticket: a fresh local window, merged by the Project Manager and added to `AGENTS.md`'s bootstrap list.
    - The port check is a `role:developer` ticket.
    - The tickets run alongside parity and don't block it.
    - All of them except the snapshot block the employee trial (#20). The snapshot blocks the DNS switch (#21).
    - Engine files stay one open pull request at a time (`docs/agents/handoff.md`, Parallel windows).
    - **Build order:**
      1. Now, alongside parity: #173, #174, #176 and #180, plus #170 (a human step) early, so #175 isn't kept waiting.
      2. #171 after #156, then #172.
      3. #175 once #170 is done.
      4. #177 after #26.
      5. #178 after parity (#65 to #73).
      6. #179 after #83, just before #21.
    - #171 to #178 and #180 block #20; #179 blocks #21.
    - The bootstrap tickets carry no `role:` label, as #26 doesn't, so the dispatcher never starts an agent on rule-path work. #180 is `role:developer`. The Project Manager adds `ready-for-agent` when each should start; a Deciding chat never does.

## Consequences

- At first there are more `needs-human` stops, each a real gap that was hidden before.
- The self-test and the production check use a little of the Project Manager's subscription and Actions time.
- A Cloudflare API token joins the secrets in the `agents` environment.
- The Project Manager stops approving each new hiccup and sees repeats as tickets instead.
- Before the trial, the Reviewer's and the Coordinator's rules no longer measure against live.
- Comments from local windows still aren't reviewed by anything. Decision 5 covers them only as a written rule.
