---
date: 2026-12-02
ticket: 85
cost: a few minutes checking Tailwind's source; three paddings left as they were
followUp: the register row on #65's two fluid paddings (Contact's hero foot, Who We Are's intro)
---

## What happened

#84's Design Brief gave `pt-4.875` and `pb-4.875` for live's 19.5px phone paddings. Tailwind v4 makes a spacing class only for multiples of 0.25 (one whole px), so those classes would build to nothing, silently. Live's 19.5px, 31.2px and 50.7px are its fluid values at 390px, not whole pixels.

## Workaround

19.5px is live's side gutter on phones, so it stays our 20px gutter (`pt-5`), under the Project Manager's answer on #85 ("Tailwind rules and classes for all responsive work, including … guttering"). 31.2px and 50.7px stay rounded and keep their "Back to live: #65" row. A Brief that names a spacing class could check it is a quarter step.
