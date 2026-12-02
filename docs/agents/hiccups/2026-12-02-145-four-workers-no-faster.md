---
date: 2026-12-02
ticket: 145
cost: two CI runs (about 26 minutes) and one change of a settled decision
followUp: a ticket for sharding or a longer cap on Build and test (needs a workflow change)
---

## What happened

The ticket settled 4 Playwright workers on CI to bring `Build and test` well under its 15-minute cap. On PR #162, CI ran 1639 tests in 12.0 and 11.1 minutes at 4 workers, against 9.9 minutes for 1563 tests at 2 on 1 Dec: no faster per test. The runner's 4 vCPUs also run the site's server and the browsers, so extra workers compete instead of adding speed. The first attempt also failed two Case Study slider tests, a flake seen at 2 workers before.

## Workaround

Back to 2 workers, decided on the Project Manager's behalf on 2 Dec 2026; the reveal fix stays. Bringing the run well under the cap needs a workflow change (sharding `Build and test` across jobs, or a longer cap), which is a separate ticket.
