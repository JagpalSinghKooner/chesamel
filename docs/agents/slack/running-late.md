# Running late

One Slack feature of the relay. `AGENTS.md`'s Slack summary links every file in this folder, one file per feature (#1008).

**Running late** (#967, ADR-0016 decision 39): `slack-due.ts`, on every dispatcher run and Coordinator watch (no `cron:` line), tells a Slack request's thread "Running late, picking this up again around <time>" when a usage-limit or API-limit wait (its wait comment on the request, a Role ticket or their pull request) lasts more than about 30 minutes, or a `paused` issue or open `production-red` has held its work that long, and "Picking this up again now." once nothing holds it; waiting for a slot or a person never counts. The record keeps what was told in a `<!-- slack-running-late -->` line (rules in `.github/agents/slack-running-late.ts`, tests in `tests/site-agents-slack-running-late.spec.ts`).
