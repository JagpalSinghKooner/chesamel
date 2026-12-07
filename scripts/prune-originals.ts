// Deletes the upload copies in dist/_astro that no built file names (#220).
// src/lib/photo.ts finds live's uploads with one lazy import.meta.glob, and the
// bundler copies every upload that glob names into dist/_astro, though a page
// only ever uses the WebPs Astro's image pipeline makes from a few of them.
// Astro already deletes the copy of each upload it resized; this deletes the
// rest: every image in dist/_astro that no HTML, CSS, JS, XML or JSON file in
// dist names. The originals under dist/wp-content/uploads are never touched.
// Run after `astro build` (package.json's build script): node scripts/prune-originals.ts

import { readdirSync, readFileSync, statSync, unlinkSync } from 'node:fs';
import { extname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const IMAGES = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif']);
const TEXT = new Set(['.html', '.css', '.js', '.mjs', '.xml', '.json', '.txt', '.webmanifest']);

// The images under _astro (names only) that none of `texts` names.
export function unusedImages(images: string[], texts: string[]): string[] {
  const named = new Set<string>();
  for (const text of texts) {
    for (const match of text.matchAll(/_astro\/([^"'\s(),?#<>]+)/g)) {
      named.add(match[1]);
      try {
        named.add(decodeURIComponent(match[1]));
      } catch {
        // A name that isn't valid percent-encoding is kept as written.
      }
    }
  }
  return images.filter((name) => !named.has(name));
}

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) walk(path, out);
    else out.push(path);
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dist = fileURLToPath(new URL('../dist/', import.meta.url));
  const assets = join(dist, '_astro');
  const images = readdirSync(assets).filter((name) => IMAGES.has(extname(name).toLowerCase()));
  const texts = walk(dist)
    .filter((path) => TEXT.has(extname(path).toLowerCase()) && !relative(dist, path).startsWith(`wp-content${sep}`))
    .map((path) => readFileSync(path, 'utf8'));
  const unused = unusedImages(images, texts);
  let bytes = 0;
  for (const name of unused) {
    const path = join(assets, name);
    bytes += statSync(path).size;
    unlinkSync(path);
  }
  console.log(`prune-originals: deleted ${unused.length} unused images from dist/_astro (${Math.round(bytes / 1024 / 1024)} MB), kept ${images.length - unused.length}`);
}
