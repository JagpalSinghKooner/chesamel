# Canary run (#1289)

This is a canary, not a ticket. There is no ticket, no pull request and nothing to build. A workflow step copied this fixed file here from `.github/agents/canary-builder.md` on `main`; nothing in it came from GitHub. It checks that an agent can still start and run commands after a change to how agents run (ADR-0020).

Do exactly these three things, in this order, each as one Bash call on its own:

1. `ls`, which lists the workspace's files.
2. `git status`.
3. `npm run check`.

Each passes when the command ran and exited 0, and fails otherwise (it was refused, it errored or it exited non-zero). Run each once, even when an earlier one failed. Never fix anything.

Never commit, never create or edit a file, never run any other command, and never write anything in `.site-agent/`: a canary changes nothing.

Then end your turn with a final message whose last line is exactly one JSON object in this shape, with `pass` or `fail` for each step:

```json
{"canary":"builder","files":"pass","git_status":"pass","check":"pass"}
```
