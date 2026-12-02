---
date: 2026-12-02
ticket: 164
cost: one full CI run (10.4 minutes, over the 8-minute criterion) and a question in the chat
followUp: Q4 on #164, answered: round-robin lists (scripts/test-shard.ts)
---

## What happened

Playwright's `--shard=i/3` split the tests evenly by count (560, 603 and 517) but cuts the list into contiguous slices in file order, so shard 1 got every slow page file (every blog post, case study and a11y check): the shards ran 10.3, 6.1 and 1.6 minutes, and `Build and test` took 10.4. `fullyParallel` and `--shuffle` don't change the cut.

## Workaround

Each shard lists every test and runs every third one through `--test-list`, falling back to `--shard` if the list can't be made. (`fullyParallel` was tried with it and dropped: see `2026-12-02-164-fully-parallel-shared-fixture.md`.)
