---
date: 2026-12-10
ticket: 1173
cost: two stopped runs (a needs-human and a needs-info) and the ticket split in two
followUp: the parked follow-up this pull request opens for a local window
---

## What happened

#1173 asks for a new `worker/package-lock.json` and a Pillow requirements file with `--hash` lines, but making either needs a command no builder Role may run: `npm install --package-lock-only` (only `npm ci --ignore-scripts` is allowed, and it needs a lockfile that already exists) and `pip` with PyPI on the network (chesamel-bot's comments on #1173 of 2026-12-10T06:32:32Z and 15:08:53Z quote the refusals). The first run also hit the #1162 sandbox refusing every command (see `2026-12-10-1163-sandbox-no-commands.md`).

## Workaround

The Project Manager chose option C on #1173: this run pinned every action by commit and added the lockfile check and Dependabot; the Worker's lockfile, its `npm ci` deploy and the Pillow hashes go to one parked follow-up that a local window builds with the Project Manager. No allow-list change.
