# Site Agents run on GitHub Actions as chesamel-bot, as the full team, before go-live

Amended by ADR-0011 (5 Dec 2026): the bootstrap exception is narrowed to gate tickets, decision 13's rule paths outside the gates wait only for a green `Agent review`, and a local Builder merges its own gate pull requests.

Amended by ADR-0012 (5 Dec 2026): four Apps instead of two (decision 26): `chesamel-reader` holds local windows' reads and `chesamel-ops` the status, Diary and Consolidation-read jobs; local windows use `chesamel-bot` only to write (decision 15).

Amended by ADR-0017 (8 Dec 2026): a local window, with the Project Manager present, may build tickets in parallel; each is still published as a `chesamel-bot` pull request through the same five checks.

Decided by the Project Manager on 29 Nov 2026, given directly to the coordinator and in deciding chats the same day. Narrows ADR-0004 a little until Slack exists, and sets when Diaries and Consolidation (ADR-0003) start. Decision 18 reverses ADR-0008's "going live no longer waits for the Site Agent team". The research behind it (claude-code-action, GitHub Apps, auto-merge, rulesets, environments, issue dependencies) was done the same day.

Why, in the Project Manager's words: one chat was doing the deciding, the running and the remembering, and that was wrong.

## Current plan

- **Who does what.**
  - Chats only decide: they write decisions into tickets and ADRs.
  - Six Site Agents (Coordinator, Content Writer, Designer, Developer, SEO Specialist, Reviewer) do the work on GitHub Actions, posting as the `chesamel-bot` App.
  - GitHub is the only memory.
  - The Project Manager writes requests, answers questions and approves what waits for them.
- **Order.**
  1. The engine, with the Developer and the Reviewer proving it.
  2. Role scope, then the other four Roles and the learning loop (Diaries and weekly Lessons).
  3. The 1:1 parity work, run through the full team.
  4. Moving page wording into content files, Arabic, the CMS, Slack.
  5. An employee trial on the Preview site, signed off by the Project Manager.
  6. Going private on GitHub Pro if the company approves, a content sync from WordPress, then the DNS switch.
- **How a ticket runs.**
  1. A ticket with one `role:` label starts when its blockers close, at most 3 at once.
  2. Its Role opens a pull request.
  3. The Reviewer checks it.
  4. It merges by itself once five checks pass: `Build and test`, `URL parity on Preview`, `Cloudflare Pages`, `Policy check` and `Agent review`.
  5. The next ticket starts.
- **What waits for the Project Manager.**
  - Risky paths: page deletion, URLs and redirects, forms and HubSpot, core Design System tokens, and the rules themselves.
  - Changes outside a Role's scope.
  - Anything still failing after 2 fix rounds (`needs-human`).
  - Every unsettled question (`needs-info`).
  - The weekly Lessons.
  - The trial's sign-off and the DNS switch.
- **Safety rules.**
  - Only the Project Manager's own account or `chesamel-bot` can start an agent.
  - Agents read only pre-filtered context and hold downscoped tokens.
  - Secrets live in an environment only `main` can use.
  - No job holding a secret runs pull request code, except the Developer building its own branch.
  - Only a second App, whose key is in the Project Manager's Keychain, can push workflow files.
  - No AI attribution anywhere, and nothing confidential while the repo is public.

**Words used here:**
- `repository_dispatch`: a GitHub event anything holding a token can fire at the repo, with a small payload.
- `workflow_run`: a workflow that starts when another finishes, always running main's copy.
- **Expected source:** the one app a ruleset accepts a required check from.
- **Downscoped token:** a token minted with fewer permissions than its App holds.

## Decisions

1. **One harness, not two.** See History: since narrowed by decisions 18, 23 and 24.
2. **Three jobs, kept separate.**
   - **Deciding:** a fresh chat per topic. It only writes decisions into tickets and ADRs.
   - **Running:** the Site Agents on GitHub Actions. No chat is involved.
   - **Remembering:** GitHub only: tickets, labels, pull requests and one pinned status issue.
3. **Engine.** GitHub Actions running `anthropics/claude-code-action`, authenticated by the Project Manager's subscription token (`CLAUDE_CODE_OAUTH_TOKEN`) for now, and by an API key or a company seat later. Moving means swapping that secret only. Actions minutes are free on this public repo. Usage limits are shared with the Project Manager's own subscription.
4. **Identity.** A custom GitHub App named `chesamel-bot` posts every agent commit, pull request and comment. There is no `claude[bot]` and no AI attribution (AGENTS.md). A comment from the Project Manager's own account (`JagpalSinghKooner`) always counts as the Project Manager.
5. **Safety.** Agents start only from labels or comments made by the Project Manager or `chesamel-bot`, and ignore everyone else. The repo is public, so anyone's issue or comment text could carry a prompt injection.
6. **Roles to start.** See History: superseded by decision 23.
7. **Merging until go-live.**
   - A pull request merges automatically once its checks are green and the `Agent review` check, posted only by `chesamel-bot`, is clean. A workflow step turns on `gh pr merge --auto`; the agent itself never merges.
   - Risky paths wait for the Project Manager's tap, through CODEOWNERS and the `Policy check`: page deletion, URL or redirect changes, forms or HubSpot, and core Design System tokens.
   - The Project Manager approves visible choices afterwards, through `docs/changes-from-live.md`.
   - The stricter Slack gates switch on with #16, #18 and #19.
8. **Review loop.** At most 2 fix rounds. After that, the label `needs-human` and an @mention of the Project Manager.
9. **Parallelism.** At most 3 tickets at once, and only tickets with no blocker between them. When a pull request merges, a workflow posts the handoff on the ticket, closes it, and starts the next unblocked `ready-for-agent` ticket, using GitHub's native issue dependencies.
10. **Notifications.** The Project Manager gets an @mention in the GitHub app for anything that needs them, plus one pinned status issue kept current. They answer a `needs-info` question by commenting from their own account, and that comment restarts the ticket. Later these move to Slack, with every answer still written to the ticket.
11. **Slack's people list.** A named list of Requesters and Content Editors lives in the repo, and only the Project Manager can change it. Anyone not on it is told to ask the Project Manager.
12. **One entry point for everything** (#17). Every trigger goes through `repository_dispatch`, which the dispatcher listens to: the Project Manager's labels and comments now, a Slack relay later (#18, #19). Moving to Slack then means adding a relay (a small Cloudflare Worker that verifies Slack's signature and calls `repository_dispatch`), not rewriting the engine. The label and comment triggers stay as a backup.
13. **The rules wait for the Project Manager too.** Changes to the rules themselves always wait for the Project Manager's tap: `site-agents/**` (Role files and `scopes.json`), `AGENTS.md`, `GLOSSARY.md`, `docs/adr/**`, `.github/**` (CODEOWNERS, the policy script and its fixtures, the Reviewer's JSON schema, every workflow), `.claude/**` (the hooks), `tests/**` and `docs/agents/**`. They join #16's risky paths. Decision 29 narrows `tests/**`.
14. **Two rulesets.** "Protect main" holds every required check and has no bypass for anyone. A second ruleset holds only "Require review from Code Owners", and only it lets the Repository admin role bypass, for pull requests only (#75).
15. **Chats post as the bot.** Deciding chats and local windows post on GitHub as `chesamel-bot`, never with the Project Manager's login, using a downscoped token from `scripts/bot-token.mjs` (#23). Until that script exists they post with the Project Manager's login and say so at the top of each comment (`docs/agents/handoff.md`). Only a comment typed from `JagpalSinghKooner`'s own account restarts a `needs-info` or `needs-human` ticket.
16. **The Reviewer reviews the Project Manager's pull requests too,** checking each against its body and its linked ticket. A send-back there only leaves comments; it never wakes a Developer onto the Project Manager's branch. The Project Manager's pull requests never auto-merge.
17. **A rebase is not a fix round.** A rebase alone never counts as one, nor does a send-back caused only by a rebase.
18. **Go-live waits for the trial again** (Q28, reversing ADR-0008's answer, and the "launch first, agents after" answer on #21). The order:
    1. the core team;
    2. parity (#65 to #73);
    3. moving page wording into content files (#96);
    4. Arabic (#14), then the CMS (#15);
    5. Slack (#18, #19);
    6. an employee trial on the Preview site, ending with the Project Manager's sign-off (#20);
    7. going private on GitHub Pro if the company approves (#97);
    8. the content sync (#83);
    9. the DNS switch (#21).

    **The trial happens before the DNS switch.**
19. **The learning loop runs through Slack too** (Q29). Feedback is saved to the agents' Diaries (#25): Needs changes and the reasons given in Slack, Reviewer send-backs, and the Project Manager's comments. The weekly Lessons are shown to the Project Manager in Slack with one Approve/Reject button per Lesson; GitHub keeps the record as a pull request that merges on the Project Manager's Approve (#26).
20. **The trial ends on the Project Manager's call** (Q30), using a checklist written into #20: every request type tried, no safety rule broken, escalations handled, the team comfortable.
21. **Content sync before cutover** (Q31, Q33). WordPress stays editable during the trial. Just before the DNS switch, content changes made on WordPress since the first import are brought across (#83).
    - The Project Manager's words: "we bring over the content changes, keep all seo and design fixes only content is updated and any new seo".
    - Only content (text, posts, images) is updated from WordPress, and new SEO from WordPress (titles and descriptions on new or changed posts) comes across too.
    - All of our SEO and design fixes are kept.
    - Where the trial also changed an item that WordPress changed, it is listed for the Project Manager to choose. That is the Project Manager's decision: they confirmed it the same day.
22. **The trial uses all six Roles.** See History: since moved into the core team by decision 23.
23. **All six Roles are in the core team** (Q34, superseding decision 6 and the placement in decision 22). They are built before parity runs, in this bring-up order:
    1. the Developer and the Reviewer prove the engine on one test ticket (#17, #24);
    2. the Coordinator is added (#79). Until Slack exists, the Project Manager writes a plain request as a GitHub issue labelled `change-request`, and the Coordinator splits it into Role tickets. Its whole-request check still applies;
    3. the Content Writer, Designer and SEO Specialist are added (#80, #81, #82). The Designer's Design Brief is posted as the handoff on a ticket that blocks the Developer's ticket, as ADR-0004 describes;
    4. parity runs through the full team.

    Slack stays after parity, before the trial.
24. **The learning loop is in the core team** (Q35). Diaries (#25) and weekly Consolidation and Lessons (#26) run from the start, so the agents learn from parity. Until Slack exists, the Project Manager approves the weekly Lesson pull request on GitHub; Approve and Reject move to Slack buttons with #18 and #19.
25. **Every started ticket names its Role** (Q36, reworded by decision 40): it carries exactly one `role:` label. #67, #68, #69 and #72 are single `role:developer` tickets, and the split parents' children carry theirs (decision 39). The Coordinator's routing is tested on new requests, not on the parity tickets.
26. **Two Apps plus a locked environment** (Q37).
    - `chesamel-bot` (agents) never has the Workflows permission.
    - A second App, `chesamel-maintainer`, has only Contents, Pull requests and Workflows write. Its key lives only in the Project Manager's macOS Keychain, set to "always ask". It is never an Actions secret, never on a bypass list and never a code owner. Local windows building the harness's workflow files use it (`scripts/bot-token.mjs --maintainer`).
    - `CLAUDE_CODE_OAUTH_TOKEN` and the bot key live in an `agents` environment that only `main` can use (no tags), with admin bypass off. There are no repository-level secrets.
    - No `pull_request` job uses secrets, and no `pull_request_target` or `workflow_run` job runs pull request code.
    - In the ruleset, `Agent review` and `Policy check` are tied to their expected source app.
27. **Requests are marked `change-request`** (Q38), only.
28. **Diaries** (Q40) are one file per entry under `site-agents/<role>/diary/`, on a `diaries` branch that #26's weekly pull request merges. A workflow step writes each entry from Feedback; the agent never writes its own (#25).
29. **New tests aren't risky** (Q41). Adding a new test file is not a risky path; changing or deleting an existing test is, and waits for the Project Manager.
30. **Role scope goes by field** (Q45). Boundaries inside content files go by field. The field groups are listed in one Project-Manager-owned file, `site-agents/scopes.json`, a rule path. A field not on the list counts as out of scope.
31. **The `Policy check` enforces Role scope** (Q46, #95). It reads the ticket's `role:` label and compares the changed files and fields, fetched through the API and never executed, against `scopes.json`. Out of scope means it waits for the Project Manager's tap, naming the file and field; it doesn't fail outright. The Reviewer catches only what a script can't, such as a Developer rewording copy.
32. **Alt text** (Q47): the Content Writer owns it in content files; the Developer owns it in Components, decorative `alt=""` included; the SEO Specialist doesn't own it.
33. **Wording during parity** (Q48): wording in Components and `src/data/` stays the Developer's, copied word for word. A follow-up ticket (#96), blocking the trial, moves page wording into files the Content Writer owns.
34. **No separate review of a Design Brief** (Q49). Live wins over the Brief, the Developer re-measures, and a send-back caused by a wrong Brief is recorded in the Designer's Diary (#25).
35. **A split parent closing triggers the Coordinator's whole-request check** against the Preview (Q50). That is the Coordinator's first real test.
36. **Images** (Q51): the Content Writer adds images only under `public/wp-content/uploads/<year>/<month>/`. `public/images/` stays the Developer's, for design assets, except `public/images/share/**`, the SEO Specialist's.
37. **#65's Developer child goes first** (Q52). It renames the shared spacing steps, so it blocks the Designer and Developer children of #66, #70 and #73, plus #67, #68, #69 and #72.
38. **The content sync gets a planned tap** (Q53) from the Project Manager, instead of a split across Roles (#83).
39. **Parity splits** (Q43).
    - #65, #66 and #70 are split into a Designer then a Developer ticket.
    - #71 is split into an SEO Specialist and a Content Writer ticket in parallel (the Content Writer does the alt text).
    - #73 is split into a Content Writer and a Designer ticket in parallel, both blocking a Developer ticket.
    - #67, #68, #69 and #72 stay single Developer tickets.
40. **Splits as native sub-issues** (Q44). Each parent loses its `role:` label, keeps its blockers (and its blocking of #14), and closes when its last child closes. Every child inherits the parent's core blockers (#24, #25, #26, #76, #79 to #82) and carries exactly one `role:` label.
41. **The Role boundaries** (the roles analysis the Project Manager accepted with Q43 to Q53), written into #23, #79 to #82 and `scopes.json` (#95):
    - **Coordinator:** no files and no Contents write; only issues, sub-issues, labels and comments.
    - **Content Writer:**
      - Only the `.md` files in `src/content/`, and in them only the fields listed for it: the wording fields, the body, alt text, and the metadata a new Insight or entry needs. Plus new images under `uploads/`.
      - Never the `.ts` files there, the design or `seo*` fields, deleting or renaming.
      - A new Page needs `tests/pages.ts`, so it waits for the tap.
    - **Designer:** no pull request and no Contents write. It runs `scripts/measure-live/` and posts a `## Design Brief` (live's measured table, token names and values (sizes: standard steps, ADR-0015), the Component choice, interaction timings, live's screenshots). A workflow step pushes its screenshots to the `screenshots` branch.
    - **SEO Specialist:**
      - The redirect, URL inventory, SEO data, SEO library and SEO script files, `public/images/share/**`, and the `seo*` fields.
      - Deleting a content file it redirects waits for the tap, and the SEO tests are rule paths.
    - **Developer:**
      - Everything else: Components, layouts, pages, `src/data/` with wording copied word for word, theme files, `public/images/**` except share images, and the design fields.
      - Never the `seo*` fields or SEO files, never new wording, never a rule path.
    - **Every Role that opens pull requests** may edit its own rows in `docs/changes-from-live.md`.
    - **Reviewer:** reviews only, checking work against live (which wins) as well as the Brief, and flagging rewording.
42. **Stay public for now** (Q54). The repo stays public during the build and trial. If the company approves the project, it moves to private with GitHub Pro, which keeps rulesets on a private repo (#97, before the DNS switch). While it is public, nothing confidential (client details, prices, employee data) goes in tickets or code.
43. **Where the wording goes** (Q55, #96). Page wording goes into each page's own content file, and shared wording into one content file per area, all owned by the Content Writer.

The open questions decisions 1 to 11 left were put on the tickets (#74, #23, #16, #17, #24, #77) with a recommendation each, and the Project Manager answered "yes to all" on 29 Nov 2026 (decision 12 came with that answer). Decisions 13 to 43 were answered "yes" the same day in deciding chats, after fresh reviews of this ADR and the tickets. The answers are in each ticket's Settled decisions. #14, #15, #18 and #19 are to be re-grilled and given a `role:` label before each starts.

### Accepted knowingly

- **The Project Manager's own pull requests can skip code-owner review** (#16 Q4, decision 14).
  - A pull request's author can't approve it, so the separate "Code owners" ruleset lets the Repository admin role bypass it, for pull requests only.
  - That weakens the safeguard on the Project Manager's own pull requests: one opened from their own account and touching a risky path merges with no second look at its code.
  - The bypass covers code-owner review only. Protect main, which requires all five checks, has no bypass, so even the Project Manager never merges past a red or missing check.
  - `chesamel-bot` can bypass nothing.
  - Since decision 15 has chats post as the bot, their pull requests get the Project Manager's approval like any agent's. So the bypass is for pull requests the Project Manager opens by hand.
- **One more fix round than ADR-0004** (#24, Q2). ADR-0004 escalates after two send-backs. Here the Reviewer can send work back twice and each send-back gets a fix round, so it is the third failing review that adds `needs-human`.

## How this narrows ADR-0004

Since decisions 23 and 24 it narrows far less than it first did: all six Roles, the Reviewer and the learning loop exist before parity, as ADR-0004 and ADR-0003 describe. What differs until Slack (#18, #19):

- **Intake:** the Project Manager is the only one who writes requests, as `change-request` issues on GitHub, and the Coordinator splits them into Role tickets (decision 23). Requesters in Slack, and Requester Approval by an explicit Approve button, arrive with #18 and #19.
- **Queue:** workflow steps, not the Coordinator, start tickets, chain them and keep the status issue current (decision 9). The Coordinator splits requests and checks the whole result.
- **Design changes:** ADR-0004 has design and layout changes wait for the Project Manager's approval before any ticket starts. The parity tickets are design changes, but the Project Manager wrote and settled each one, so that approval is already given, and their pull requests auto-merge. Risky paths still wait (decisions 7 and 13), and visible choices are approved afterwards through `docs/changes-from-live.md`.
- **Escalation:** ADR-0004 escalates after the Reviewer sends a ticket back twice. Here a ticket gets at most 2 fix rounds before `needs-human` (decision 8): the third failing review escalates, one more round than ADR-0004 (see Accepted knowingly).
- **Lessons:** approved on GitHub until Slack, then with Slack buttons (decision 24).
- **Unchanged:** Roles hand work to each other through tickets and `docs/agents/handoff.md`; the Designer's Design Brief is the handoff on a ticket that blocks the Developer's; the Reviewer checks each ticket's quality, never whether a whole request matches what was asked; only the Project Manager creates or changes a Role.

## Consequences

- The overnight-lane coordinator retires: no chat runs tickets, merges or keeps the queue. `AGENTS.md` and `docs/agents/handoff.md` say so.
- **Bootstrap.** These tickets need workflow or rule-path changes, or come before the harness can run them: the engine (#23, #16, #17, #24), the status issue (#77), Role scope (#95), the four added Roles (#79, #80, #81, #82) and the learning loop (#25, #26).
  - Each starts from a fresh local window the Project Manager opens, posting as `chesamel-bot`, with workflow files pushed through `bot-token.mjs --maintainer` (decision 26).
  - The Project Manager merges each.
  - Criteria that only a workflow running from `main` can show are marked "verified after merge".
  - The parity tickets are the full team's first real work.
- **Build order.**
  1. The engine: #74; #23; #16, then #75; #17; #24, then #76.
  2. #95 (Role scope), then #79, then #80, #81 and #82, with #25 then #26 alongside.
  3. #77, after the whole core team, since it starts the queue.
  4. Parity: every parity ticket or child is blocked by #24, #76, #79 to #82, #25 and #26, and #65's Developer child goes first (decision 37).
  5. Then #96, #14, #15, #18 and #19, #20, #97 (private repo, if approved), #83, #21.
- **Five required checks:** an agent's pull request merges once `Build and test`, `URL parity on Preview`, `Cloudflare Pages`, `Policy check` and `Agent review` pass, and the Project Manager has approved anything that waits for them.
- **Until #76, nothing technical stops a merge.** Before `Agent review` is required, anyone with write access could merge an unreviewed pull request. So "Allow auto-merge" stays off until #76 turns it on (after requiring `Agent review`), and #24's auto-merge step tolerates it being off. Until then the Project Manager merges by hand.
- **Least privilege.**
  - The Apps' permissions are a ceiling. Each job, and `bot-token.mjs`, mints its own downscoped token.
  - Only #24's verdict job, which never runs model output as code, ever gets Checks write.
  - The Coordinator and the Designer get no Contents write.
  - Every workflow sets an explicit `permissions:` block, read-only by default, and no job running agent or pull request code has a `GITHUB_TOKEN` with `checks: write`.
  - The App has no Actions permission: the dispatcher starts jobs with the workflow's own `GITHUB_TOKEN`.
- **Secrets and pull request code.**
  - Secrets live only in the `agents` environment, which only `main` can use, so a pull request branch never receives one, even if it edits a workflow (decision 26).
  - No job that holds a secret runs a pull request's code, except the Developer job, whose work is building and testing its own branch (started from `main` by `workflow_dispatch`).
  - The `Policy check` runs on `pull_request_target` against main's checkout and reads the changes through the API.
  - The Reviewer works in main's checkout, with the pull request's head in a read-only subfolder whose `.claude/`, `CLAUDE.md` and `AGENTS.md` are never loaded.
  - The verdict job never checks out the pull request, and `show_full_output` is never used.
- **Pre-filtered context:** a Site Agent reads only a file a workflow step wrote: the ticket body (whose author must be the Project Manager or `chesamel-bot`) and the comments by those two. Its `gh` commands are restricted, so no one else's text reaches the model.
- No human reads code before it reaches `main` unless it waits for the Project Manager. The guardrails are the five checks, `Agent review` pinned to `chesamel-bot` as its only source, the `Policy check`, the fix-round cap and a fast revert.
- Parallel pull requests can conflict. With strict "up to date" checks off and no merge queue on a user-owned repo, only the dependency edges keep tickets that touch the same files apart.
- **Register churn:** every parity pull request adds rows to `docs/changes-from-live.md`, so parallel ones conflict there often. Each conflict means a rebase run, then a fresh `Agent review` on the new head, which costs usage although it is never counted as a fix round.
- **Rule paths wait too:** a parity pull request that changes an existing test or touches any other rule path waits for the Project Manager (decisions 13 and 29).
- Agent runs draw on the Project Manager's subscription limits. Three tickets at once use them up faster.
- The `CLAUDE_CODE_OAUTH_TOKEN` is long-lived and tied to one person, so it is rotated if it leaks.
- **Human steps** are `ready-for-human` tickets that block the work needing them:
  - creating both Apps, the `agents` environment and the Keychain entries (#74, before #23);
  - requiring the `Policy check` and creating the code-owner ruleset (#75, after #16);
  - requiring `Agent review` from `chesamel-bot`, then turning on "Allow auto-merge" (#76, after #24);
  - going private on GitHub Pro, if the company approves (#97, after #20).
- **Go-live is later than ADR-0008 said:** it waits for Arabic, the CMS, Slack and the trial (decision 18), so the agents have been used for real by employees before chesamel.com points at the new site.

## History

The original wording of decisions the Project Manager later replaced, kept so earlier tickets and comments still make sense.

- **1. One harness, not two (original).** The core of the Site Agent team is built now, and the 1:1 parity tickets (#65 to #73, ADR-0008) are its first real work. The core is #23 (Roles and brain folders), #16 (the PR policy check and CODEOWNERS), #17 (Role agents working their tickets) and #24 (the Reviewer). Slack (#18, #19, #20) and Diaries and Consolidation (#25, #26) come after launch. *Changed by:* decisions 23 and 24 (all six Roles and the learning loop in the core team) and 18 (Slack and a trial before go-live).
- **6. Roles to start (original).** Developer and Reviewer only. The Designer, Content Writer and SEO Specialist are added when tickets need them. *Superseded by* decision 23.
- **22. The trial uses all of ADR-0004's Roles (original, Q32).** Coordinator, Content Writer, Designer, Developer, SEO Specialist and Reviewer, one ticket per added Role (#79 to #82), each after the core team and parity. *Changed by* decision 23: they are built in the core team, before parity, and still block the trial.
