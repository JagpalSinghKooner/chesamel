---
date: 2026-12-06
ticket: 366
cost: about 30 minutes; the world map (item 6) left for a follow-up
followUp: none
---

## What happened

Two parts of #365's Design Brief didn't hold. (1) It said live shows each person's name and role over the Join us photo; on live they show only on hover (`motion.mjs --select=".swiper-slide" --shots /who-we-are/network/`: `team-member-info` opacity 0 -> 1, and `text.mjs` marks every name `[hidden]` at rest). It also put the photo at `w-46` "already there", but the Marquee's gap is padding inside each item, so our photo was 156px wide, not live's 185px (`measure.mjs --ours`). (2) It asked for the world map as an inline SVG, which ADR-0005 forbids outside `Icon` and `BrandmarkRings`, and `npm run check:toolkit` refuses it (`inline-svg`, and `hex` for the map's own colours once the file is under `src/`).

## Workaround

Built live's hover (re-measured), and sized each item as its frame plus the gap. The map is left as an `<img>` and goes to a `decide` follow-up, since allowing it needs an ADR change (a gate).
