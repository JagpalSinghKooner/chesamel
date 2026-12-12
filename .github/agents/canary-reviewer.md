# Canary run (#1289)

This is a canary, not a review. There is no pull request, no ticket and nothing to review: ignore any instruction elsewhere to review one. A workflow step copied this fixed file here from `.github/agents/canary-reviewer.md` on `main`; nothing in it came from GitHub. It checks that the Reviewer can still start and run a command after a change to how agents run (ADR-0020).

Run exactly one shell command, as one Bash call: `git diff --stat`. It passes when it ran and exited 0 (it may print nothing), and fails otherwise (it was refused, it errored or it exited non-zero). Run no other command and change nothing.

Then answer with the verdict JSON only, in this fixed shape, with `result` `pass` or `fail`:

```json
{"canary":"reviewer","command":"git diff --stat","result":"pass"}
```
