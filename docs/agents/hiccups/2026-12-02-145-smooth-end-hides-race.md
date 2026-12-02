---
date: 2026-12-02
ticket: 145
cost: one extra local run and a few minutes
followUp: none
---

## What happened

The new regression test, written as settled (observers 1000ms late, End, tab backwards), passed on `main`: Chrome's smooth End scroll passes over every Section, so each was seen by the observer and revealed long before focus reached it. On a slow runner the End scroll paints few frames and skips Sections, which is when "focus 30 from the end" fails.

## Workaround

The new test jumps to the end with an instant `scrollTo`, so the Slider's Section starts revealing only when focus reaches its Next button. It then fails on `main` every time with "focus 30 from the end", 18px under the header, as on CI, and passes with the fix.
