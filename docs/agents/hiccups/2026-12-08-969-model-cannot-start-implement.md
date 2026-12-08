---
date: 2026-12-08
ticket: 969
cost: A few minutes of reading; a workaround in the run rules
followUp: a parked follow-up on #969's pull request
---

## What happened

#969 gives the Developer and the Harness Developer `implement` and asks their run rules to say when it is used. Its `SKILL.md` in our copy carries `disable-model-invocation: true` (`grep -n "disable-model-invocation" site-agents/skills/mattpocock/skills/engineering/implement/SKILL.md` printed line 4), and his own `writing-for-agents/SKILL-MECHANICS.md` says such a skill "only the human typing its name can invoke", so the model's Skill tool can't start it. `to-tickets` and `triage`, two of the Coordinator's four from #960, carry the same line (the same grep over `skills/` printed lines 4 of both), and `run-coordinator.md` tells it to use them.

Separately, `implement`'s own steps run the full test suite and then call `code-review`, which neither builder Role has and our run rules forbid (only the touched tests; the Reviewer reviews).

## Workaround

The builders' run rules tell them to read `implement`'s `SKILL.md` with the Read tool at the start of mode `build` and leave out its whole-suite run and its `code-review` call. The plugin still installs it. The Coordinator's run rules were left as #960 wrote them; the follow-up asks how its two should be used.
