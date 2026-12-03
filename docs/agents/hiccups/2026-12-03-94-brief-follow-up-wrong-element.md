---
date: 2026-12-03
ticket: 94
cost: about 10 minutes and a temporary probe test against live
followUp: none
---

## What happened

#93's Design Brief raised a follow-up, "Team card photo filter change on hover (300ms ease)", naming #94, from `motion.mjs --click` printing `ran: <img block.w-full.h-auto>: transition filter 300ms ease`. A probe on live showed that `img` is the header's white logo (`chesamel-logo-white.svg`, class `block w-full h-auto group-hover:!brightness-0 duration-300`), not a Team Member's photo: the photos are `block w-full h-full object-cover` with filter `none`. `motion.mjs` names an element only by its tag and classes, so two images with similar classes read alike. The Team card photo's real hover (a 60% Indigo overlay and turning rings) only showed when the script was pointed at it with `--select='.team-member-card .image-container'`.

## Workaround

Nothing built for the filter on Our Team. The photo hover and the header logo became follow-ups in #94's pull request, each with a Design Brief first.
