---
date: 2026-12-10
ticket: 1262
cost: Two red full suites on main (runs 48570163479 and 48583479971), a needs-info stop and a restart
followUp: Fixed in #1262's pull request
---

## What happened

`tests/site-agents-measure-live.spec.ts:105` (text.mjs) failed on main after #1271, which changed nothing it reads. Its fixture HTML holds `<img src="https://chesamel.com/b.png">`, and `page.setContent` waits for every image to load, so each run fetched an image from live chesamel.com: a slow or blocking live could time the test out. It passed 3 of 3 here (about 0.5 s a run, against a few ms for the file's other tests). Unverified: the exact error in run 48583479971, since the run rules give no access to the job's log.

## Workaround

The test now answers every request outside the page itself with an empty 404 (`page.route`) and asserts the one image request was caught, so it never reaches live. What it checks about `extractText` is unchanged.
