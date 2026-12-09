# The laptop is for building and ideating only: the Project Manager approves from Slack

Date: 8 Dec 2026. Decided by the Project Manager in a Deciding chat. Amends ADR-0016 decision 15 and ADR-0017 decision 4. Parent #1045; tickets #1046 to #1050.

## Context

The Project Manager kept the Mac on so a local window could approve and merge from their GitHub account in Chrome, and asked whether a cloud browser (agent-browser.dev) could take that over: "my laptop is used only when i want to build locally or ideate with claude". The browser was never the blocker. Every Role already runs its own headless Chrome on GitHub Actions. What tied work to the Mac was the Project Manager's GitHub approval on their own list, GitHub's code-owner rule, the Lesson pull requests and the Keychain prompts for workflow pushes.

## Decision

1. **The laptop is for building locally and ideating only.** Tickets, tests, reviews, approvals and merges run with it shut. A Deciding chat needs the Mac's Keychain to post as `chesamel-bot`, so it counts as ideating.
2. **No cloud browser holds the Project Manager's login.** The Roles keep Playwright's Chromium on Actions; a gap becomes a ticket.
3. **The Project Manager's Approve press in `#web-pm` counts for their whole list** (`PM_ONLY_PATHS`), on the head it was posted for, as their GitHub approval does (#1046). The post carries the pull request's "For the Project Manager" summary. Their Slack account uses two-factor sign-in. This replaces ADR-0016 decision 15's "still needs their real GitHub approval".
4. **GitHub's code-owner rule goes.** `.github/CODEOWNERS` is removed (#1049) and the ruleset stops requiring a code-owner review (#1050), only after decision 3 is live, so there's never a time when the list needs no approval.
5. **A Lesson pull request merges by itself** once every Lesson in it has an Approve or Reject in `#web-pm` (#1048).
6. **"close", "pause" and "resume" from `#web-pm`** close a `production-red` or `consolidation-failed` issue and switch the team (#1047).
7. **Local windows stop pushing workflow files from the Mac.** A ticket that changes `.github/workflows/**` goes to the Harness Developer on GitHub Actions. This replaces ADR-0017 decision 4's Keychain-prompt route.
8. **Still with the Project Manager's own hands:** a pull request that changes a `cron:` line is merged from the GitHub phone app when `#web-pm` says so (#294), and GitHub settings pages (rulesets, Actions policies, secrets) stay with a local window while they are there.
9. **The last laptop approval** is #1046's own pull request, which touches their list.

## Considered

- **A cloud browser (agent-browser) signed in as the Project Manager.** Rejected: it hands an agent their whole GitHub account, its saved session is plain text unless encrypted, and GitHub's passkey and sudo prompts still need them.
- **Approving in the GitHub phone app.** Rejected as the everyday route: the Project Manager doesn't want to approve pull requests on GitHub. Kept only for the rare `cron:` merge.

## Consequences

Anyone who gets into the Project Manager's Slack account could approve a gate change; two-factor sign-in is the guard. The `Policy check` becomes the only place their list is enforced, so a bug there is no longer caught by GitHub's code-owner rule.
