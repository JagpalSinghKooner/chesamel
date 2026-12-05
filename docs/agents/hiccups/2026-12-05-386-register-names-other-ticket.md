---
date: 2026-12-05
ticket: 386
cost: a few minutes; a ticket may be left open for work that is now done
followUp: none
---

## What happened

Ticket 386 (a follow-up from #358, opened through #380) copies live's paragraph and list spacing in an open role's description. The register row it settles in `docs/changes-from-live.md` (the "description still starts higher" row for `/careers/<role>/`) already named #359 as "Back to live: … (the description's paragraph and list spacing)". So the same work seems to have two tickets: #359 and #386. A Developer run may not read other tickets (`gh issue view` is refused), so it can't check whether #359 is still open or covers anything else.

Also, the screenshot server on port 4321 stopped `npx playwright test` again, as `2026-12-04-381-shots-widths-env-only.md` records; stopping it first worked.

## Workaround

Built the spacing under #386 and removed #359 from that row. Unverified: #359 is still open and covers only this spacing; if so, it can be closed as done by #386. Opening a follow-up for work the register already names an open ticket for could check for that ticket first.
