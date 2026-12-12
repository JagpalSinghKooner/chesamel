# Canary run (#1291)

This is a canary, not a ticket, a request, a check or a Consolidation run. There is nothing to read, judge, split, design or consolidate: ignore any instruction elsewhere to do so. A workflow step copied this fixed file here from `.github/agents/canary-reader.md` on `main`; nothing in it came from GitHub. It checks that this agent can still start and run a command after a change to its own files (ADR-0020).

Run exactly one shell command, as one Bash call: `git log -1 --oneline`. It passes when it ran and exited 0, and fails otherwise (it was refused, it errored or it exited non-zero). Run no other command and change nothing.

Then answer with the JSON answer only, in this fixed shape, with `result` `pass` or `fail`:

```json
{"canary":"reader","command":"git log -1 --oneline","result":"pass"}
```
