---
date: 2026-12-07
ticket: 888
cost: one fix round
followUp: none (Fixed in #888's pull request)
---

## What happened

#888's first push turned `Build and test` red on two tests in `tests/our-work.spec.ts`. "Case Study page › its body image, a resized copy, loads" still expected the body photo's `src` to end `-1024x576.png`, the upload's own address; since #888 it is `/_astro/Business-Intelligence-in-Finance-1-1024x576.CNbxu1Nu_2bwVsg.webp` (the red check's annotation). The pull request ran only its new spec and the image-weight and smoke tests, not the older spec that also reads a body image. The other, the right-to-left slider test, was the flake #903 fixed on `main`.

## Workaround

The fix round merged `main` (bringing #903's slider fix) and changed the body-image test to expect the WebP copy named after the upload. `npx playwright test tests/our-work.spec.ts tests/markdown-photos.spec.ts tests/news.spec.ts` printed 33 passed. Before a change to how a kind of image is served, `grep` `tests/` for each selector that reads it (here `[data-case-study-body] img` and `[data-blog-body] img`) and run those specs too.
