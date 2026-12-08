# Local windows may build in parallel

Date: 8 Dec 2026. Amends ADR-0013 (Q3), ADR-0011 and, for local windows only, ADR-0009's "never from a chat" and the Bootstrap exception in `AGENTS.md`.

## Context

ADR-0013 allowed at most one local window, which only settles tickets (the Decider) and never builds once the Harness Developer runs on GitHub Actions. On 8 Dec 2026 the Slack build had about 25 harness tickets left, built one at a time in the Harness lane (about 20 hours). In the Project Manager's words: "when working locally we should be allowed to build in parallel, only GitHub keeps the rules we set as that's for the non tech team."

## Decision

1. **A local window may build tickets in parallel**, each in its own subagent with its own context and its own worktree (`.worktrees/<n>-<slug>`), as many at once as it judges safe, only while the Project Manager is present. Each builder uses the Matt Pocock skills `tdd`, `diagnosing-bugs` and `code-review`.
2. **It claims what it builds.** Before starting a ticket it adds `claimed` with a comment "Claimed by <session name>" and takes `ready-for-agent` off, so GitHub's lanes never start the same ticket; it never adds `in-progress`.
3. **The same gates on GitHub.** Every local build is published as a pull request by `chesamel-bot` and passes the same five checks (`Build and test`, `URL parity on Preview`, `Cloudflare Pages`, `Policy check`, `Agent review`); nothing merges any other way.
4. **It picks tickets that touch different files**, so parallel builds rarely conflict, and keeps a ticket that changes `.github/workflows/**` on GitHub's Harness Developer unless the Project Manager agrees to that push's Keychain prompt; before such a push it runs the Harness Developer's workflow-permission check by hand: `workflowRefusals()` from `harness-push-workflows.ts` on a bundle of the branch (the command is in `docs/agents/local-windows.md`, "Keychain"), pushing only when it finds no refusal.
5. **GitHub's rules are unchanged.** The lanes (Site 3, Harness 1), the Roles and their scopes, and everything the non-technical team touches through Slack or GitHub stay as ADR-0013 and the ADRs after it set them.

## Considered

- **A second Harness lane slot on GitHub.** Rejected for now: most Slack tickets edit the same few files, so two at once mostly produce rebase runs.
- **Keep one local window that only decides.** Rejected: it left the build waiting about 20 hours on one slot.

## Consequences

The local window's builds skip the Harness Developer's push job (its `agents` environment check, and its workflow-permission check unless run by hand as decision 4 says); the `Policy check`'s Role scope and the `Agent review` still apply to every pull request. Parallel builds use the Claude allowance faster; a usage limit pauses them all.
