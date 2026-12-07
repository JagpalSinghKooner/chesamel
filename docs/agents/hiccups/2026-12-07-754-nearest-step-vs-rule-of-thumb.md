---
date: 2026-12-07
ticket: 754
cost: two test runs and a reading of ADR-0015 for two choices the nearest-step rule alone didn't settle
followUp: none
---

## What happened

Two conversions in #754 couldn't take ADR-0015's "nearest step" at face value:

1. An Insight hero's text column at 1024px: live's 45.28vw less 24px is 440px, whose nearest container is `max-w-md` (448px). With it, `tests/insight-detail.spec.ts` ("no Insight or open-role hero text sits on the rings") failed on `/case-studies/business-intelligence-in-finance/` at 1024px: the title reached the rings, an AA rule (R2) that a size can't break.
2. Our Team's intro row goes side by side once its row is 1280px wide. With `--container-7xl` gone, `max-w-7xl` caps the row at 1232px, so no width-based layout can tell 1280px from 1440px apart: structure has to change at a breakpoint. Live's change is at 1408px, exactly halfway between `xl` and `2xl`, and `tests/team-intro-row.spec.ts` checked 1300px (under) and 1440px (beside), widths between the breakpoints.

## Workaround

1. `lg:max-w-sm` (384px), the step under the nearest, at 1024px; `xl:max-w-xl` from 1280px, the nearest, passes.
2. `2xl`, by ADR-0015 decision 3 ("A change live makes at another width happens at the nearest one", with its tie rule taking the larger); the spec now checks 1024 and 1280px (under) and 1536px (beside). The register row says so, with the 1408 to 1535px difference.
