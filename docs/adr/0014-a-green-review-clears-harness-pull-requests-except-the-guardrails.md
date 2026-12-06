# A green Agent review clears Harness Developer pull requests, except the guardrails

Decided by the Project Manager on 6 Dec 2026 in the local window (session chesamel-15), on #658. Amends ADR-0013 decision 1 ("every pull request it opens waits for the Project Manager's approval, whatever it changes").

## Why

The first Harness Developer pull requests (#654, #657) waited silently for the Project Manager's approval with every check green, and the Project Manager didn't know anything waited: "again we are stuck with me not knowing something waits". Asked whether the window should approve them, the Project Manager said: "b, because i am not technical so i will not know any better". So the approval on a Harness pull request was a tap, not a second review: the Reviewer already read every change.

GitHub's ruleset on `main` also requires a code-owner review on the gates (`.github/CODEOWNERS`), whatever the `Policy check` says (#642).

## Decision

1. **A green `Agent review` clears a Harness Developer pull request like any other.** The `Policy check` judges it by its files, not its Role: `PM_ONLY_ROLES` (#630) goes.
2. **The guardrails still wait for the Project Manager:** the gates (`.github/workflows/**`, `.github/policy/**`, `.github/CODEOWNERS`, `site-agents/**`, `.claude/**`, `AGENTS.md`), plus page deletion, URLs and redirects, and forms and HubSpot, as for every Role (`PM_ONLY_PATHS`). These are the rules the agents run under, and the paths GitHub makes the Project Manager code owner for (#642), so the two never disagree.
3. **Loudly.** A Harness Developer pull request that waits for the Project Manager starts its body with `## For the Project Manager`: two or three plain sentences on what it changes for them and what could go wrong. The `Policy check` @mentions the Project Manager, and the status issue lists it under "Needs you" (#636, #642). The Reviewer checks the section is there and plain.

## Considered options

- **Every Harness pull request waits (ADR-0013 as written):** the Project Manager taps on changes they say they can't judge, and nothing tells them one waits.
- **Nothing waits:** fully hands-off, but the agents could loosen their own rules with only the Reviewer checking.

## Consequences

- Most Harness work (`.github/agents/**`, `scripts/**`, tests, `docs/agents/**`) merges on a green review, once #653's auto-merge lands.
- The Project Manager is asked only about the guardrails, with a plain-English summary and a notification.
- Built in #658: `policy.ts`, its tests, and the Harness Developer's run rules.
