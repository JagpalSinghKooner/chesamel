---
date: 2026-12-06
ticket: 396
cost: two failed local test runs and a debug test, about 10 minutes
followUp: none
---

## What happened

A test that scrolled the breadcrumb's top to the header's foot never saw the header turn white: the breadcrumb was still mid-reveal (moved down about 25px), and the header's observer measures the breadcrumb while it is still moved. Switching to `reducedMotion: 'reduce'` then zeroed every transition (the logo's read `1e-05s`), so the transition couldn't be checked in the same test.

## Workaround

The test keeps normal motion, reads the logo's transition first, and scrolls the breadcrumb 40px past the header's foot. The late flip itself is a follow-up in the pull request.
