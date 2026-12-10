---
date: 2026-12-10
ticket: 1162
cost: two test runs and a re-pinned context budget; the sandbox's first real run is unverified
followUp: none
---

## What happened

Adding the sandbox stop rule to the four builders' run rules took each one 28 to 75 estimated tokens past `tests/site-agents-context-parts.spec.ts`'s budget, even after cutting the sentence down. Separately, the run could not read Claude Code's own install (reading `/home/runner/.local/bin` was refused as outside the workspace) to check its sandbox setting names (`sandbox.network.allowedDomains`, `allowUnsandboxedCommands`, `autoAllowBashIfSandboxed`), so they are written from memory of Claude Code's documentation.

## Workaround

Re-pinned the budget at today's values with a note, as #1040 and #1122 did, since the Project Manager settled the stop rule. The `model-sandbox` action fails the job unless a sandboxed command is refused `example.com`, and the first builder run after the merge shows whether Claude Code reads the settings as written.
