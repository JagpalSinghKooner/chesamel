---
date: 2026-12-04
ticket: 310
cost: one counted failure and needs-human on #304
followUp: "#338"
---

## What happened

`tests/interactions-parity.spec.ts:16` (delivery model tiles at 390px) failed on both attempts of #304's CI on b41fb0a (run 47405526982), reading `rgb(116, 67, 255)` where it expects Indigo `rgb(115, 66, 255)`. #304 doesn't touch the tiles, and `main` passed. The test waits a fixed 400ms for a 0.3s fade, so on a slow runner it read the colour a frame early. The Reviewer counted the red check and labelled #304 `needs-human`.

## Workaround

None needed this time: #305's merge left #304 conflicting, so the dispatcher's rebase run pushes a new head and CI runs again. #338 asks for a wait that ends when the colour settles.
