---
date: 2026-12-02
ticket: 164
cost: one red CI run (a failure in each shard) and the review gate's one retry
followUp: Q4 corrected on #164: fullyParallel dropped
---

## What happened

Turning on `fullyParallel` with the round-robin lists made one `measure-live` test fail in each shard on CI (blank pages), though both files passed locally. A worker ran a file's tests in separate batches, and `tests/measure-live.spec.ts`'s `afterAll` deletes the temp site that the file's other tests share, so the next batch found it gone.

## Workaround

Dropped `fullyParallel`: round-robin alone keeps the shards balanced, and each file's share of a shard runs as one batch, as before. A test file whose hooks clean up shared state can't take per-test scheduling.
