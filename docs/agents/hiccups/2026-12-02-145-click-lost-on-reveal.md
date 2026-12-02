---
date: 2026-12-02
ticket: 145
cost: one full local test run and a rework of the fix
followUp: none
---

## What happened

The fix as first written showed a Section on any focus. A click focuses its button on mousedown, so a Section not yet revealed jumped 2rem up between mousedown and mouseup and the click was lost: 7 existing tests failed (sliders, the newsletter form, the logo strip's pause button, filters, the Network pager).

## Workaround

The listener acts only on keyboard focus (`:focus-visible`), as the ticket's register row says ("Keyboard focus shows a revealing Section at once"). All 7 pass again.
