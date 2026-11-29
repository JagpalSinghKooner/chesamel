# Site Agents run on GitHub Actions as chesamel-bot, starting with a Developer and a Reviewer

Decided by the Project Manager on 29 Nov 2026, given directly to the coordinator. Narrows ADR-0004 for the first version of the Site Agent team, and moves Diaries and Consolidation (ADR-0003) to after launch. The research behind it (claude-code-action, GitHub Apps, auto-merge, rulesets, issue dependencies) was done the same day.

Why, in the Project Manager's words: one chat was doing the deciding, the running and the remembering, and that was wrong.

## Decisions

1. **One harness, not two.** The core of the Site Agent team is built now, and the 1:1 parity tickets (#65 to #73, ADR-0008) are its first real work. The core is #23 (Roles and brain folders), #16 (the PR policy check and CODEOWNERS), #17 (Role agents working their tickets) and #24 (the Reviewer). Slack (#18, #19, #20) and Diaries and Consolidation (#25, #26) come after launch.
2. **Three jobs, kept separate.**
   - **Deciding:** a fresh chat per topic. It only writes decisions into tickets and ADRs.
   - **Running:** the Site Agents on GitHub Actions. No chat is involved.
   - **Remembering:** GitHub only: tickets, labels, pull requests and one pinned status issue.
3. **Engine.** GitHub Actions running `anthropics/claude-code-action`, authenticated by the Project Manager's subscription token (the `CLAUDE_CODE_OAUTH_TOKEN` secret) for now, and by an API key or a company seat later. Moving means swapping that secret only. Actions minutes are free on this public repo. Usage limits are shared with the Project Manager's own subscription.
4. **Identity.** A custom GitHub App named `chesamel-bot` posts every agent commit, pull request and comment. There is no `claude[bot]` and no AI attribution (AGENTS.md). A comment from the Project Manager's own account (`JagpalSinghKooner`) always counts as the Project Manager.
5. **Safety.** Agents start only from labels or comments made by the Project Manager or `chesamel-bot`, and ignore everyone else. The repo is public, so anyone's issue or comment text could carry a prompt injection.
6. **Roles to start: Developer and Reviewer only.** The Designer, Content Writer and SEO Specialist are added when tickets need them.
7. **Merging until launch.**
   - A pull request merges automatically once `Build and test`, `URL parity on Preview` and `Cloudflare Pages` are green and the `Agent review` check, posted only by `chesamel-bot`, is clean. A workflow step turns on `gh pr merge --auto`; the agent itself never merges.
   - Risky paths wait for the Project Manager's tap, through CODEOWNERS and the policy check: page deletion, URL or redirect changes, forms or HubSpot, and core Design System tokens.
   - The Project Manager approves visible choices afterwards, through `docs/changes-from-live.md`.
   - The stricter Slack gates switch on with #16, #18 and #19.
8. **Review loop.** At most 2 fix rounds. After that, the label `needs-human` and an @mention of the Project Manager.
9. **Parallelism.** At most 3 tickets at once, and only tickets with no blocker between them. When a pull request merges, a workflow posts the handoff on the ticket, closes it, and starts the next unblocked `ready-for-agent` ticket, using GitHub's native issue dependencies.
10. **Notifications.** The Project Manager gets an @mention in the GitHub app for anything that needs them, plus one pinned status issue kept current. They answer a `needs-info` question by commenting from their own account, and that comment restarts the ticket. Later these move to Slack, with every answer still written to the ticket.
11. **Slack, later.** A named list of Requesters and Content Editors lives in the repo, and only the Project Manager can change it. Anyone not on it is told to ask the Project Manager.
12. **One entry point for everything** (added the same day, #17). Every trigger goes through one GitHub entry point, `repository_dispatch`, which the dispatcher listens to: the Project Manager's labels and comments now, a Slack relay later (#18, #19). Moving to Slack then means adding a relay (a small Cloudflare Worker that verifies Slack's signature and calls `repository_dispatch`), not rewriting the engine. The label and comment triggers stay as a backup.

The open questions these decisions left were put on the tickets (#74, #23, #16, #17, #24, #77) with a recommendation each, and the Project Manager answered "yes to all" on 29 Nov 2026. The answers are in each ticket's Settled decisions.

### Accepted knowingly

- **The Project Manager's own pull requests bypass code-owner review** (#16, Q4). A pull request's author can't approve it, so "Repository admin" goes on Protect main's bypass list, for pull requests only. That weakens the safeguard on the Project Manager's own pull requests: one of them touching a risky path merges with no second look. `chesamel-bot` can never bypass.
- **One more fix round than ADR-0004** (#24, Q2). ADR-0004 escalates after two send-backs. Here the Reviewer can send work back twice and each send-back gets a fix round, so it is the third failing review that adds `needs-human`.

## How this narrows ADR-0004 for the first version

- **Roles:** only the Developer and the Reviewer exist. The Designer, Content Writer and SEO Specialist arrive when a ticket needs one. There is no Coordinator yet: the Project Manager writes and settles tickets in Deciding chats, and workflow steps (not a Site Agent) keep the queue: they start tickets, chain them and keep the status issue current. The Coordinator Role arrives with Slack (#18, #19).
- **Intake:** tickets come from the Project Manager, not from Requesters in Slack, so there are no Change Requests yet and no Requester Approval. Approval as ADR-0004 defines it (an explicit Approve button in Slack) switches on with #19.
- **Escalation:** ADR-0004 escalates after the Reviewer sends a ticket back twice. Here a ticket gets at most 2 fix rounds before `needs-human` (decision 8): the third failing review escalates, one more round than ADR-0004 (see Accepted knowingly).
- **Brain:** each Role still keeps its Role description in its own folder (#23). Feedback reaching the Diaries and Consolidation (ADR-0003, #25, #26) come after launch, so no Lesson exists before then.
- **Unchanged:** Roles hand work to each other through tickets and `docs/agents/handoff.md`; the Reviewer checks each ticket's quality, never whether a whole Change Request matches what was asked; only the Project Manager creates or changes a Role.

## Consequences

- The overnight-lane coordinator retires: no chat runs tickets, merges or keeps the queue. `AGENTS.md` and `docs/agents/handoff.md` say so.
- The core tickets themselves (#23, #16, #17) are worked before the harness can run them, so each starts from a fresh local window the Project Manager opens (`docs/agents/handoff.md`), and the Project Manager merges it. #24 and the status issue (#77) are worked the same way, since both add workflow files, which `chesamel-bot` can't push (#17, Q8). The parity tickets are the harness's first real work.
- No human reads code before it reaches `main` unless it touches a risky path. The guardrails are the required checks, the `Agent review` check pinned to `chesamel-bot` as its only source, the policy check, the fix-round cap and a fast revert.
- Parallel pull requests can conflict. With strict "up to date" checks off and no merge queue on a user-owned repo, only the dependency edges keep tickets that touch the same files apart.
- Agent runs draw on the Project Manager's subscription limits. Three tickets at once use them up faster.
- The `CLAUDE_CODE_OAUTH_TOKEN` is long-lived and tied to one person, so it is rotated if it leaks.
- Human steps are `ready-for-human` tickets that block the work needing them: creating and installing the App and adding its secrets (#74, before #23); requiring the policy check and code-owner review (#75, after #16); turning on "Allow auto-merge" and requiring `Agent review` from `chesamel-bot` (#76, after #24).
- The parity tickets #65 to #73 are blocked by #24 and #76, so they start only once the loop runs by itself.
