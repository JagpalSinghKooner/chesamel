---
date: 2026-12-02
ticket: 90
cost: one 8-minute run with the work thrown away, and #90 on needs-human
followUp: the run rules (`.github/agents/run-*.md`) could say to run tests in the foreground and never end a turn while waiting on a background command; a rule path, so for the Project Manager
---

## What happened

After the Project Manager answered #90's question, [SEO Specialist: build #90](https://github.com/JagpalSinghKooner/chesamel/actions/runs/46898544202) restarted. Having made its changes, it started the full test suite in the background and ended its turn with "The full suite is still running; I'll commit and open the pull request once it reports." In a headless run, ending the turn ends the run, so nothing was committed or pushed, and the Report job added `needs-human` (52 turns, about 8 minutes).

The run rules say to serve the build "in the background" for screenshots, but nothing says to wait for tests in the foreground, or that ending a turn ends the run.

## Workaround

None yet: restarting #90 may hit the same thing. The Project Manager decides whether to restart it now or after the run rules say to run tests in the foreground.
