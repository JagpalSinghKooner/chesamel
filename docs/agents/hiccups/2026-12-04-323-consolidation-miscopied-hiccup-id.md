---
date: 2026-12-04
ticket: 323
cost: Consolidation's first scheduled run posted nothing (3 Lessons and 18 repeats lost until the next due run)
followUp: "Fixed in #323"
---

## What happened

Consolidation's first `schedule` run (run 47356446747, 14:40 UTC on 4 Dec) failed in the Apply job: `repeat 3: "docs/agents/hiccups/2026-12-02-158-rule-path-in-developer-ticket.md" isn't an open hiccup in this run`. The real file is `docs/agents/hiccups/2026-12-01-158-rule-path-in-developer-ticket.md`; the model took the date from its neighbour `2026-12-02-158-fix-round-body-unreadable.md`. The answer (artifact `answer`) held 3 Lessons and 18 repeats citing 60+ paths from 133 open hiccups. The output schema took any string as a hiccup id, so nothing pushed back before Apply, and under Q99 that one id dropped the whole answer. Nobody was told: a red scheduled run alerts no one.

## Workaround

None at the time: a failed run doesn't count as the last run (`consolidation-due.ts`), so the next due check retries. #323 adds enums of this run's ids to the schema, drops a bad hiccup citation instead of failing, and opens a `consolidation-failed` issue on any failed run.
