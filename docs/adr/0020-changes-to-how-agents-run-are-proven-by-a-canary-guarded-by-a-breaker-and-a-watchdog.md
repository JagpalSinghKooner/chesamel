# Changes to how agents run are proven by a canary, guarded by a breaker and a watchdog, and undone with one tap

Date: 10 Dec 2026. Decided by the Project Manager in the grill of the 10 Dec incident (#1235, Q1 to Q11). Builds on ADR-0019 (decisions 8 and 9) and leaves its rules standing, except one narrow exception to decision 9's freeze (decision 6 below). The fix tickets are #1289 to #1297, sub-issues of #1235.

## Context

At 05:33 UTC on 10 Dec 2026, #1221 (#1162, the agent sandbox) merged. It turned on Claude Code's sandbox for every model step and added `.github/actions/model-sandbox`, whose own check (a sandboxed `curl` refused) passed. It was approved on the Project Manager's named list after the diff was read, with all five checks green.

From 05:36 to 08:17 every builder run failed on its first shell command: Claude Code's sandbox (seccomp inside a nested user namespace) can't start on GitHub's hosted runners. Each run stopped with `needs-human` within minutes, freed its slot, and the dispatcher started the next frontier ticket, which failed the same way. **25 tickets** were stopped, each costing a model run. Nothing alerted anyone: the Project Manager's "How's it going" at about 07:50 led a local window to the failures. At 08:20 #1228 reverted #1221, opened and merged from the Project Manager's account on their yes in chat, since no Role could build a fix; the window then took `needs-human` off the 25 by hand. **About 2 hours 47 minutes with no agent work.**

Four causes:

1. **No real test before merge is possible for a change to how agents run.** Model steps run only from `main`'s workflows with the `agents` environment's secrets, so a pull request's CI never starts a real agent. Unit tests and a self-check that didn't start the sandbox the way Claude Code does passed.
2. **Nothing stopped the damage.** The dispatcher treats each `needs-human` as that ticket's own problem and fills the freed slot, so one system-wide fault burns through the queue.
3. **Nothing told anyone.** No alert for many runs failing the same way; the status issue listed each `needs-human`, but nothing said the system was broken.
4. **Recovery was manual.** The undo needed a person, and 25 restarts were done by hand.

The sandbox itself was settled on #1162: a machine-level network lock (Harden-Runner), not Claude Code's sandbox. #1162's remaining tickets wait on the canary and the breaker here.

## Decision

1. **A canary after every merge that changes how agents run.** A short, real agent run on `main` right after the merge. No real ticket starts until it passes; a failure holds the queue and posts to `#web-pm`. (#1289, #1290)
2. **Which merges start the canary:** #1170's list of the system's own files (`.github/workflows/**`, `.github/policy/**`, `.github/agents/**`, `.github/actions/**`, `worker/**`) plus `scripts/**`. One list, never a second copy. (#1290)
3. **Which agents the canary runs:** the Developer and the Reviewer every time, since a broken Reviewer means nothing can merge, not even a fix, plus any other agent whose own files the merge touches. (#1289, #1291)
4. **A circuit breaker.** 3 agent runs in a row ending failed or `needs-human` within 60 minutes trip it; usage and API limit waits and `needs-info` don't count. It holds the fill, posts to `#web-pm` naming the last system merge, and runs the canary itself. A pass resumes by itself; a fail holds for the Project Manager, whose resume restarts every ticket the breaker stopped (`restart-waiting`, #632). The hold is a `breaker` issue, separate from `paused`, and holds only the fill. (#1292)
5. **Undo is one tap by the Project Manager, never automatic.** The breaker's post carries an Undo button. The revert is made by a plain script with no model, since the agents may be what is broken. (#1293)
6. **An exact revert merges without the Reviewer.** A no-model check posts `Agent review` when the pull request is exactly the reverse of one merge on `main`. The Project Manager's Approve press is still required. That revert alone may merge while paused: the one exception to ADR-0019 decision 9's freeze. (#1294)
7. **Until #1290 and #1292 merge,** a local window approves a pull request that changes how agents run (on the Project Manager's named list, ADR-0019 decision 8) only while it is actively watching: it checks the first real agent run within 15 minutes of the merge and pauses the team if it fails. Never while idle or overnight. The canary and breaker tickets go first. After they merge, ADR-0019's approval rules carry on unchanged.
8. **A watchdog for a silent queue.** The Slack relay Worker's Cloudflare timer, every 30 minutes, starts a no-model health check. A stall (a free slot and a ready ticket but no start for 30 minutes, or a ticket `in-progress` with no finished run for 3 hours) pokes the fill once, then posts once to `#web-pm`. (#1295)
9. **A health headline** at the top of the status issue: Paused, Held by the breaker, Production red, Queue stuck, Canary running, or Healthy. (#1296)
10. **A Slack self-test after every merge that touches the Slack path**, because Undo and Approve live in Slack. Medium priority. (#1297)

### What ADR-0019 keeps

- **Decision 8:** only the Project Manager decides an approval as the Project Manager. Decision 7 above narrows when a local window uses that route for changes to how agents run; it grants nothing new.
- **Decision 9:** only the Project Manager resumes a pause. The breaker never touches `paused`: its own `breaker` issue holds only the fill, never the `Policy check` or auto-merge, and its automatic resume after a passing canary lifts only that hold. The one change to decision 9 is decision 6's exact revert merging while paused.

## Considered

- **A real agent run before merge.** Declined: it would hand the Claude key to code nobody has approved yet (ADR-0019). The canary runs on `main`, after the approval.
- **An automatic revert when the canary or breaker fails.** Declined: an outside outage of Claude or GitHub would undo a good change. Undo stays one tap by the Project Manager.
- **GitHub's `schedule` as the watchdog.** Declined: it drops most runs and delays others by hours (#265). The Worker's Cloudflare timer drives it instead.
- **Claude Code's sandbox on GitHub's hosted runners.** Declined on #1162 after this incident: it can't start there. A machine-level network lock replaces it.

## Consequences

Each merge that changes how agents run costs one short canary run, for the Developer and the Reviewer at least, and delays the next real ticket until it passes. A system-wide fault now stops after 3 failed runs instead of burning the queue, and the Project Manager hears about it in `#web-pm` with an Undo button, even from a phone. A silent queue is noticed within about 30 minutes. Until the canary and the breaker merge, changes to how agents run are approved only while a window is watching, which can slow them. The status issue says in one word whether the system is healthy.

`AGENTS.md`'s lines for these rules come from each fix ticket as it lands, not from this ADR.
