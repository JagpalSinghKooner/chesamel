# Status questions

One Slack feature of the relay. `AGENTS.md`'s Slack summary links every file in this folder, one file per feature (#1008).

**Status questions** (#966, ADR-0016 decision 37; rules in `.github/agents/slack-status.ts`, tests in `tests/site-agents-slack-status.spec.ts`): a typed thread reply from anyone in `people.json` that plain word matching reads as a status question ("Where's my request?", "Any update?", "What's the status?" and the like, nothing more in it) gets the newest request in that thread's plain status at once, before any other step and with no model run, first names only ("2 of 3 tasks done, the design part waits for Jagpal's go-ahead"), read from its state, its Role tickets' labels and their open pull requests' Preview and Approve records; it starts nothing and changes nothing on GitHub but noting a listed asker other than the Requester as having posted in the thread (decision 26).
