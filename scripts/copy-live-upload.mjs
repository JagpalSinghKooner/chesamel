// Copies one image from live chesamel.com's uploads into public/ at the same
// path, so it keeps its old address (#80 Q66, ADR-0009 decision 36). The
// Content Writer's only way to add an image: nothing from any other site, no
// other folder, and never over a file that is already there.
//
//   node scripts/copy-live-upload.mjs https://chesamel.com/wp-content/uploads/2024/05/team.jpg
//   node scripts/copy-live-upload.mjs /wp-content/uploads/2024/05/team.jpg

import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';

export const LIVE = 'https://chesamel.com';
const MAX_BYTES = 15 * 1024 * 1024;
const PATH = /^\/wp-content\/uploads\/\d{4}\/\d{2}\/[A-Za-z0-9][A-Za-z0-9._-]*\.(png|jpe?g|webp|gif|svg|avif)$/i;

/**
 * The path for a URL or path on live that matches `pattern`, or null when it
 * isn't one: another host, plain http, a port, a query, a hash, `..` or `//`.
 * Shared with scripts/compress-video.mjs (#489), which takes live's videos.
 */
export function livePath(arg, pattern) {
  let path = String(arg ?? '').trim();
  if (/^https?:\/\//i.test(path)) {
    let url;
    try {
      url = new URL(path);
    } catch {
      return null;
    }
    if (url.protocol !== 'https:' || !['chesamel.com', 'www.chesamel.com'].includes(url.hostname) || url.port || url.search || url.hash || url.username) return null;
    path = url.pathname;
  }
  if (path.includes('..') || path.includes('//')) return null;
  return pattern.test(path) ? path : null;
}

/**
 * The upload path for a URL or path on live, or null when it isn't one of
 * live's uploads: another host, another folder, `..`, a query or an extension
 * that isn't an image.
 */
export const uploadPath = (arg) => livePath(arg, PATH);

async function main() {
  const path = uploadPath(process.argv[2]);
  if (!path) {
    console.error('Give one image under https://chesamel.com/wp-content/uploads/<year>/<month>/ (Q66).');
    process.exit(1);
  }
  const out = `public${path}`;
  if (existsSync(out)) {
    console.log(`${out} is already there: nothing copied.`);
    return;
  }
  const res = await fetch(`${LIVE}${path}`, { redirect: 'error' });
  const type = res.headers.get('content-type') ?? '';
  if (!res.ok) throw new Error(`Live answered ${res.status} for ${path}`);
  if (!type.startsWith('image/')) throw new Error(`Live sent ${type || 'no content type'} for ${path}, not an image`);
  const body = Buffer.from(await res.arrayBuffer());
  if (body.length > MAX_BYTES) throw new Error(`${path} is ${body.length} bytes, over ${MAX_BYTES}`);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, body);
  console.log(`Copied ${LIVE}${path} to ${out} (${body.length} bytes).`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
