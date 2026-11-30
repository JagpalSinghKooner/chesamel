# Hiccups

Every error or hiccup hit while working a ticket: a flaky test, a tool or permission that got in the way, a ticket that contradicted itself, work left behind. The Project Manager reads this to see what keeps going wrong and to open tickets that fix it (asked for on 29 Nov 2026, while #16 was worked).

**How to log one.** Add a row at the top of the table in the same pull request as the ticket you hit it on. Say what happened, what it cost (time, a CI run, a stop), the workaround used, and the follow-up: a ticket number, a question posted, or "none". When a follow-up lands, update its row's Follow-up to say so. The repo is public: nothing confidential goes here.

| Date | Ticket | What happened | Cost | Workaround | Follow-up |
| --- | --- | --- | --- | --- | --- |
| 29 Nov 2026 | #16 | `Build and test` failed once on `tests/section-layouts.spec.ts:117` ("tabbing backwards through What We Do at 390px": focus 30 from the end) on a pull request that changes no site code; it passes on `main`. Flaky | One 13-minute CI run | Re-ran CI with an empty commit | Asked on #24: a ticket to fix the test, and a retry-once rule before a fix round is counted |
| 29 Nov 2026 | #16 | `chesamel-bot` and `chesamel-maintainer` can't re-run a workflow job (no Actions permission, by design in ADR-0009), so a flaky failure can only be retried by a new push or by the Project Manager | A junk empty commit and a full CI run instead of re-running one job | Empty commit | Same question on #24 |
| 29 Nov 2026 | #16 | The ticket said the risky-path comment posts "as `chesamel-bot`", but its own decision 26 says the workflow uses only `GITHUB_TOKEN` | A `needs-info` stop | Asked; answered Q5 (post as `github-actions[bot]`) | None: settled on #16 |
| 29 Nov 2026 | #16 | #16 didn't say what shape "the Requester's name and their original words quoted" takes in a pull request body | Part of the same stop | Asked; answered Q6 (`Requester: <name>` line and a `> …` quote) | None: settled on #16, recorded in `AGENTS.md` |
| 29 Nov 2026 | #23 | Edits to `AGENTS.md`, `GLOSSARY.md`, `docs/agents/handoff.md` and `docs/changes-from-live.md` were left uncommitted in the Project Manager's working tree after PR #99 merged | #16 had to be built in a separate worktree to keep them out | Separate worktree | Landed in their own pull request on 30 Nov 2026 (#23) |
