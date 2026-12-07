---
date: 2026-12-07
ticket: 220
cost: one extra build and a read of Astro's asset code, about 15 minutes
followUp: none
---

## What happened

The photos live under `public/wp-content/uploads/`, and Astro's image pipeline (`getImage()` from `astro:assets`) resizes only an imported image, so `src/lib/photo.ts` finds each upload through one lazy `import.meta.glob` over that folder. The first build with it wrote 636 MB to `dist/_astro` (`du -sh dist/_astro`): the bundler copies every upload the glob names, used or not. Astro deletes the copy of each upload it resized and that nothing else names (`generateImagesForPath()` in `node_modules/astro/dist/assets/build/generate.js`), but never the copies of uploads no page shows.

## Workaround

`package.json`'s build now runs `node scripts/prune-originals.ts` after `astro build`: it deletes every image in `dist/_astro` that no HTML, CSS, JS, XML or JSON file in `dist` names (709 files, 371 MB on 7 Dec 2026), leaving `dist/_astro` at 96 MB. The originals under `dist/wp-content/uploads/` are never touched. A cleaner fix (an Astro integration hook, or moving the uploads under `src/`) would change `astro.config.mjs` or every content file's image path, both outside this ticket.
