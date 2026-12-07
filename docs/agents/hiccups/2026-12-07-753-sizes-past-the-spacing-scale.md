---
date: 2026-12-07
ticket: 753
cost: one choice per size past 384px, taken in the build rather than settled in the ticket
followUp: none
---

## What happened

Tailwind's spacing steps stop at `96` (384px), but about 20 sizes in `src/**` were larger: ring decorations (`size-175`, 700px), hero heights (`min-h-136`), panel widths (`w-111`), offsets (`xl:end-115`, the Insight rings' `min(544px, 37.78vw)` below the hero) and a "Read more" cap (`max-h-400`). The ticket's rule ("the standard step nearest") gives `96` for each, which would shrink a 700px ring to 384px or move the hero's pause button under the "/ solutions" panel. The ticket names these values but not what to do past `96`.

## Workaround

Each took the nearest Tailwind class ADR-0015 lists: a width over 384px takes the named width scale (`w-md` … `w-4xl`, which `w-`, `min-w-` and `max-w-` accept), a square ring takes that width with `aspect-square`; a height takes `96` or the screen (`min-h-svh`, `max-h-screen`); an offset that is a share of the element takes a fraction (`translate-y-3/5`, `end-2/5`). Each is named in the pull request's handoff. A rule in ADR-0015 for sizes past `96` would make the next conversion ticket (containers, grids and widths) quicker.
