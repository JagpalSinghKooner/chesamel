# A green Agent review clears Harness Developer pull requests, except the guardrails

Decided by the Project Manager on 6 Dec 2026 in the local window (session chesamel-15), on #658. Amends ADR-0013 decision 1 ("every pull request it opens waits for the Project Manager's approval, whatever it changes").

## Why

The first Harness Developer pull requests (#654, #657) waited silently for the Project Manager's approval with every check green, and the Project Manager didn't know anything waited: "again we are stuck with me not knowing something waits". Asked whether the window should approve them, the Project Manager said: "b, because i am not technical so i will not know any better". So the approval on a Harness pull request was a tap, not a second review: the Reviewer already read every change.

Unverified: GitHub's ruleset on `main` requires a code-owner review (`require_code_owner_review`), whatever the `Policy check` says, as found on #642 (#605, #609 and #619 sat `BLOCKED` with every check green until the Project Manager approved them).

## Decision

1. **A green `Agent review` clears a Harness Developer pull request like any other.** The `Policy check` judges it by its files, not its Role: `PM_ONLY_ROLES` (#630) goes.
2. **The guardrails still wait for the Project Manager:** the gates (`.github/workflows/**`, `.github/policy/**`, `.github/CODEOWNERS`, `site-agents/**`, `.claude/**`, `AGENTS.md`), plus page deletion, URLs and redirects, and forms and HubSpot, as for every Role (`PM_ONLY_PATHS`). These are the rules the agents run under. GitHub's ruleset on `main` also requires a code-owner review, and `.github/CODEOWNERS` on `main` still owns more than this (all of `/.github/`, `/docs/agents/`, `/docs/adr/`, `/GLOSSARY.md` and the design-token files, read on 6 Dec 2026). #642 (settled 6 Dec 2026, queued for the Harness Developer) narrows CODEOWNERS to exactly the Project Manager's list and the gates, with a test that keeps the two in step. **Until #642 merges, decision 1 doesn't hold for files CODEOWNERS still owns:** GitHub keeps waiting for a code-owner review there.
3. **Loudly.** A Harness Developer pull request that waits for the Project Manager starts its body with `## For the Project Manager`: two or three plain sentences on what it changes for them and what could go wrong. The `Policy check` @mentions the Project Manager, and the status issue lists it under "Needs you" (#636, #642). The Reviewer checks the section is there and plain.

## Considered options

- **Every Harness pull request waits (ADR-0013 as written):** the Project Manager taps on changes they say they can't judge, and nothing tells them one waits.
- **Nothing waits:** fully hands-off, but the agents could loosen their own rules with only the Reviewer checking.

## Consequences

- Most Harness work (`.github/agents/**`, `scripts/**`, tests, `docs/agents/**`) merges on a green review, once #653's auto-merge lands.
- The Project Manager is asked only about the guardrails, with a plain-English summary and a notification.
- Built in #658: `policy.ts`, its tests, the Harness Developer's run rules, and the AGENTS.md lines that still say every Harness pull request waits (`PM_ONLY_ROLES`). CODEOWNERS is narrowed in #642, which must merge for decision 1 to hold everywhere.
