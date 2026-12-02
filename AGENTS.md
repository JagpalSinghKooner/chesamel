# Chesamel

Rebuild of https://chesamel.com/.

## Agent skills

### Issue tracker

Issues are tracked in GitHub Issues for this repo, via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Default vocabulary: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

### Handoff

Each ticket runs in a fresh context window. Starting or finishing a ticket: follow `docs/agents/handoff.md`.

### Site Agents

Tickets are run by Site Agents on GitHub Actions (`anthropics/claude-code-action`), posting as the `chesamel-bot` GitHub App, never from a chat (ADR-0009). Three jobs stay separate:

- **Deciding:** a fresh chat per topic, which only writes decisions into tickets and ADRs. It never runs, merges or queues tickets.
- **Running:** the six Roles (Coordinator, Content Writer, Designer, Developer, SEO Specialist and Reviewer) on GitHub Actions. A ticket names its Role with one `role:` label. Agents start only from labels or comments made by the Project Manager (`JagpalSinghKooner`) or `chesamel-bot`, and ignore everyone else. Every trigger reaches the dispatcher through one entry point, `repository_dispatch`, so a Slack relay can be added later without changing it.
- **Remembering:** GitHub only: tickets, labels, pull requests and the pinned status issue.

**Chats post as the bot.** A Deciding chat or a local window posts on GitHub as `chesamel-bot`, never with the Project Manager's login: run `export GH_TOKEN=$(node scripts/bot-token.mjs)` first (it mints a one-hour App token from the key in the Mac's Keychain, #23 and #74) and commit as `chesamel-bot[bot]`. So a bot comment never counts as the Project Manager: only a comment typed from `JagpalSinghKooner`'s own account restarts a `needs-info` or `needs-human` ticket.

**Bootstrap exception:** these tickets need workflow or rule-path changes, or come before the harness can run them, so they are worked from fresh local windows the Project Manager opens: the engine (#23, #16, #17, #24), the status issue (#77), Role scope (#95), the four added Roles (#79, #80, #81, #82) and the learning loop (#25, #26). Each posts as `chesamel-bot`, pushes workflow files through `bot-token.mjs --maintainer`, and is merged by the Project Manager (ADR-0009).

**Requests before Slack:** the Project Manager writes a plain request as a GitHub issue from their own account and labels it `change-request`; the Coordinator splits it into Role tickets (#79). A `change-request` on anyone else's issue, or `chesamel-bot`'s, starts nothing. Slack (#18, #19) comes after the parity work and before the employee trial (#20), which comes before the DNS switch (#21, ADR-0009).

**Workflow files** are pushed only by `chesamel-maintainer`, never `chesamel-bot`: `export GH_TOKEN=$(node scripts/bot-token.mjs --maintainer)`, which the Mac's Keychain asks the Project Manager to allow each time. Secrets live only in the `agents` environment, usable from `main` alone.

**Role folders:** each Role reads its own folder and nothing from another's (#23). The Developer: `site-agents/developer/` (`role.md`, `lessons.md`). The Reviewer: `site-agents/reviewer/`. The Coordinator: `site-agents/coordinator/`. The Content Writer: `site-agents/content-writer/`. Every Role first loads `site-agents/company-knowledge.md`. Only the Project Manager changes them (`.github/CODEOWNERS`).

**The engine** (#17, #24, #79): five workflows, with their rules in `.github/agents/engine.ts`, `.github/agents/review-rules.ts` and `.github/agents/coordinator-rules.ts`, and tests in `tests/site-agents-engine.spec.ts`, `tests/site-agents-review.spec.ts` and `tests/site-agents-coordinator.spec.ts`.

- **`forwarder.yml`** turns a `ready-for-agent` label, a `change-request` label on an issue the Project Manager wrote (`kind: request`), the Project Manager's comment on a `needs-info` or `needs-human` ticket, the Project Manager removing `needs-human`, a merged pull request and a manual run into `repository_dispatch`. It drops anything from anyone else.
- **`dispatcher.yml`** listens only to `repository_dispatch` (payload in `docs/agents/handoff.md`). After a merge it posts the pull request's `## Handoff` on the ticket and each ticket it unblocks, closes the ticket (and a split parent with its last child), and starts the Developer on any agent pull request that now conflicts. Then it starts frontier tickets, lowest number first, at most 3 carrying `in-progress`. A ticket whose Role has no `role-<role>.yml` yet is left alone, and a `role:coordinator` ticket is never started from the frontier (#79, Q64).
- **`role-developer.yml`** works one ticket: it reads only a context file a step wrote, may run only the commands in `engine.ts`, opens a pull request labelled `agent-pr` with `Ticket: #<n>`, and stops with `needs-info` (a question) or `needs-human` (a cap: 300 turns or 120 minutes). The model is the repository variable `AGENT_MODEL`.
- **`role-coordinator.yml`** (the Coordinator, #79) runs in mode `split` on a `request` (or the Project Manager's restart of one) and in mode `check` on `request-done`, after `main`'s `Cloudflare Pages` check is green. It takes no slot (Q61). The model holds a read-only token, changes no files, and answers JSON matching `.github/agents/coordinator-output.schema.json`. A separate apply job, the only one with Issues write (never Contents), validates it and asks (`needs-info`), opens the Role tickets as sub-issues with blockers and adds `ready-for-agent` last, or comments the whole-request check. A mismatch reopens the request with new tickets carrying `Sent back: #<n>`; the third adds `needs-human`, as do a cap (80 turns, 30 minutes) and bad output (Q60 to Q63).
- **`role-designer.yml`** (the Designer, #81) works one `role:designer` ticket from the frontier, holding a slot (Q76). Its folder is `site-agents/designer/`. The model holds a read-only token, changes no files, measures live with `scripts/measure-live/` (including `motion.mjs` for interaction timings) and answers JSON matching `.github/agents/designer-output.schema.json`. A separate apply job, the only one with a write token (Issues, and Contents only for the `screenshots` branch and `repository_dispatch`), validates it and either asks (`needs-info`) or pushes live's screenshots to `screenshots`, posts the `## Design Brief` as the handoff on the ticket and each ticket it blocks, closes the ticket (and a split parent with its last child) and fires `freed`. A cap (80 turns, 30 minutes) or bad output adds `needs-human` (Q75 to Q77).
- **`review.yml`** (the Reviewer, #24) runs after CI finishes on a pull request by the Project Manager or `chesamel-bot`. A red first CI attempt is re-run once. With `Build and test`, `URL parity on Preview` and `Cloudflare Pages` green, a read-only Reviewer reads a prompt file a step wrote (main's checkout, the pull request read only in `pr/`, its `CLAUDE.md`, `.claude/` and `.mcp.json` deleted) and gives verdict JSON. A separate verdict job, the only one with Checks write, validates it and posts `Agent review` with one review comment. On an `agent-pr` pull request a send-back or a red required check (a `Policy check` that only waits for approval never is) starts a fix round (`repository_dispatch`, kind `fix`); the third counted failure, a cap (80 turns, 30 minutes) or bad output adds `needs-human`. A rebase head's failure wakes but never counts. On anyone else's pull request it only comments.
- **`role-content-writer.yml`** (the Content Writer, #80) is a copy of `role-developer.yml` with its own run rules (`.github/agents/run-content-writer.md`) and tools (`contentWriterTools` in `engine.ts`): the Developer's, plus `WebFetch` on `chesamel.com` only (Q65) and `scripts/copy-live-upload.mjs`, which copies an image from live's uploads to the same path (Q66). Same caps (Q69). Fix rounds, restarts and rebases on any `agent-pr` pull request start the ticket's own Role (`prRole` in `engine.ts`, Q67), not always the Developer. Tests in `tests/site-agents-content-writer.spec.ts`.
- The Developer's Report job turns on auto-merge (`gh pr merge --auto --squash`) for its new pull request; until #76 turns on "Allow auto-merge" that only logs a notice, and the Project Manager merges by hand, after reading it.

**Diaries** (#25, decision 28): `.github/workflows/diary.yml` and the review workflow's verdict job write each piece of Feedback, as `chesamel-bot`, into the Diary of the Role that did the work: one file per entry under `site-agents/<role>/diary/` on the `diaries` branch, which #26's weekly pull request merges. The Feedback: a Reviewer send-back (a finding marked `cause: design-brief` goes to the Designer's Diary), a comment or review typed from `JagpalSinghKooner`'s own account on a ticket with one `role:` label or its pull request (`diary-relay.yml` wakes it for reviews), and a Coordinator send-back ticket carrying one `Sent back: #<n>` line. No agent writes a Diary. Rules in `.github/agents/diary-rules.ts`, tests in `tests/site-agents-diary.spec.ts`.

**Consolidation** (#26, ADR-0003): `.github/workflows/consolidation.yml` checks daily at 06:00 UTC and runs 7 days after the last run or once 10 tickets (closed as completed, one `role:` label) have finished since, whichever comes first, skipping while a Lesson pull request is open (Q95, Q98). A read-only model reads the new Diary entries (on `diaries`, not yet on `main`) and every current Lesson, and answers JSON; a separate job opens one pull request labelled `consolidation` from a `consolidation-<date>` branch, `diaries` merged in and each Lesson (L1, L2…) added to its Role's `lessons.md` or Company Knowledge's "Lessons for every Role", citing its entries and @mentioning the Project Manager. A contradiction is only listed under "Flagged, not proposed" (Q100). Nothing new to learn opens no pull request. The Project Manager comments `Drop L2` (or deletes it in the diff), then approves; the approval turns on auto-merge (Q97). A failure is a red run that posts nothing (Q99). Rules in `.github/agents/consolidation-rules.ts`, tests in `tests/site-agents-consolidation.spec.ts`.

**Role scope:** each Role's files and content-file fields are listed in `site-agents/scopes.json` (a rule path), and the `Policy check` makes a change outside its ticket's Role wait for the Project Manager (#95). It reads the ticket from the pull request's `Ticket: #<n>` line or `<n>-slug` branch, takes its one `role:` label, and compares the changed files, and each changed frontmatter field and the body of a `src/content/**/*.md` file, against `scopes.json` on `main`. A field on no list waits for every Role.

**The repo is public:** nothing confidential (client details, prices, employee data) goes in tickets, comments or code.

The overnight-lane coordinator (a chat running tickets in parallel worktrees and merging them) is retired.

## Workflow

- One branch and one pull request per ticket. Name the branch `<issue number>-<short-slug>` and reference the issue in the pull request.
- Never commit or push to `main` directly. `main` changes only by merging a pull request.
- Merge only when CI (the `Build and test` and `URL parity on Preview` checks) and the Cloudflare Pages Preview are all green, and, for a Change Request, the Requester has given Approval. Once the harness is live (#16, #24, #76), a pull request needs five checks: `Build and test`, `URL parity on Preview`, `Cloudflare Pages`, `Policy check` and `Agent review`. A docs-only pull request (every changed file a `.md` file outside `src/`, `public/` and `.github/`, rule in `.github/agents/docs-only.ts`) gets `Build and test` green at once and `URL parity on Preview` green once the Preview is up, without their build and tests (#132). A workflow step turns on auto-merge for an agent's pull request; no agent merges. A pull request touching a risky path waits for the Project Manager's approval (ADR-0009): page deletion, URL or redirect changes, forms or HubSpot, core Design System tokens, and the rules themselves (`site-agents/**`, `AGENTS.md`, `GLOSSARY.md`, `docs/adr/**`, `.github/**`, `.claude/**`, `docs/agents/**`, and changing or deleting an existing file under `tests/**`; adding a new test file is fine).
- **The `Policy check`** (#16, `.github/workflows/policy.yml`, rules in `.github/policy/policy.ts`) fails a pull request that touches a risky path without an approving review from `JagpalSinghKooner` on its current head commit (a later push needs a fresh approval; the Project Manager's own pull requests pass). The risky paths: *page deletion:* a deleted or renamed file under `src/pages/` or `src/content/`; *URLs and redirects:* `public/_redirects`, `public/_headers`, `urls/**`, `astro.config.mjs`; *forms and HubSpot:* `src/data/forms.ts`, `src/data/consent.ts`, `src/components/organisms/Form.astro`, `src/components/organisms/CookieBanner.astro`, `src/components/molecules/FormField.astro`, `src/components/lib/form.ts`, `src/components/lib/form-styles.ts`; *core Design System tokens:* `src/styles/theme.css`, `src/data/theme.ts`, `src/design-system/colours.ts` and any changed or removed line inside `global.css`'s `@theme` blocks (a new token at the end of `@theme static` is fine); and the rules listed above. `.github/CODEOWNERS` lists the whole-file ones. It also fails AI attribution in a commit or the pull request body, and a Change Request's pull request (its ticket's parent is labelled `change-request`) whose body lacks a `Requester: <name>` line and the Requester's original words as a `> …` quote. A change outside the ticket's Role scope (#95, `.github/policy/scope.ts`) waits the same way as a risky path, naming each file and field; so does a pull request with no ticket or whose ticket hasn't exactly one `role:` label. The Project Manager's own pull requests skip it. A failure that only waits for the approval is marked `approval only` and is never a fix round.
- When you add a page, add its path to `tests/pages.ts` so the smoke and accessibility tests cover it.
- Every difference from live chesamel.com (changed, removed or added) gets its row in `docs/changes-from-live.md` in the same PR.
- Every ticket carries a Settled decisions section. If you hit a choice the ticket doesn't settle, stop, add the `needs-info` label, comment the question, and wait. Don't pick an answer. Open tickets that predate this rule are rewritten into the template and grilled just before they start.
- Answers that outlive the ticket go into the repo (`GLOSSARY.md`, an ADR or a `src/data/` file), and the ticket links to where.

## Commit rules

- Never add AI attribution anywhere on GitHub: no Claude co-author trailer in commits, no Claude Code footer in pull requests, issues or comments. `.claude/settings.json` turns attribution off, and `.claude/hooks/no-ai-attribution.sh` blocks any command that carries it.
- Every commit and pull request made for a Change Request must name the Requester and quote their original request.
