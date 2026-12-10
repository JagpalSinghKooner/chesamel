// Shrinks a picture embedded in an SVG under public/ (#1080, the Project
// Manager on 9 Dec: "re-encode it at the size it is displayed, re-embed it,
// with no visible change, print the before and after sizes and a side-by-side
// check"). The one way a builder Role resizes an image: it takes the SVG's
// path and the widest it is shown on the site, and nothing else (#1059's
// hiccup, docs/agents/hiccups/2026-12-09-1059-no-image-tool.md).
//
//   node scripts/shrink-svg-image.mjs public/images/partners/british-american-business.svg --width=206
//
// `--width` is the widest the SVG is shown on any page, in CSS pixels (measure
// it with scripts/measure-live/). The check renders the SVG at twice that, for
// high-density screens. For each embedded PNG, JPEG or WebP (a `data:` URI on
// an <image>'s href or xlink:href), it tries smaller copies of the picture,
// smallest first, at the shares of its width in SHARES, each re-encoded in the
// same format, and keeps the first whose render of the whole SVG matches the
// original's: PSNR at least MIN_PSNR dB, on white and on black. The <image>'s
// own width and height stay as they are, so the picture fills the same box.
// When no smaller copy matches it re-encodes the picture at full size, kept
// only if that is smaller and matches too. It writes the SVG back only when it
// is smaller, and prints the sizes, each picture's old and new pixels, the
// PSNR, and the renders of before and after (and the two side by side) as PNGs
// under scripts/measure-live/out/shrink-svg-image/<name>/, inside the
// checkout, so a plain `cp` or copy-in-checkout.mjs copies them (#870).

import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { isAbsolute, normalize, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';

/** The shares of the picture's width tried, smallest first; a full-size re-encode comes last. */
export const SHARES = [0.1, 0.125, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.75];
/** The lowest PSNR, in dB, at which a render counts as unchanged. 40 dB and over is not visible. */
export const MIN_PSNR = 40;
/** Renders are this many times the CSS width, for high-density screens. */
export const DENSITY = 2;
/** The widest `--width` accepted, in CSS pixels. */
export const MAX_WIDTH = 4000;
/** Where the renders go: inside the checkout (git ignores `scripts/measure-live/out/`). */
export const RENDERS_DIR = 'scripts/measure-live/out/shrink-svg-image';
/** The renders' folder for one SVG: RENDERS_DIR/<the file's name without .svg>. */
export const rendersDir = (path) => `${RENDERS_DIR}/${String(path).split('/').at(-1).replace(/\.svg$/i, '')}`;

const FORMATS = { png: 'png', jpeg: 'jpeg', jpg: 'jpeg', webp: 'webp' };
// An <image> element's href or xlink:href holding a base64 raster.
const IMAGE = /(<image\b[^>]*?\b(?:xlink:)?href\s*=\s*)(["'])data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=\s]+)\2/gi;

/**
 * The SVG's path relative to the checkout, or null unless it is one `.svg`
 * file under public/ inside the checkout: no `..`, no absolute path outside it.
 */
export function svgPath(arg, root = process.cwd()) {
  const raw = String(arg ?? '').trim();
  if (!raw || raw.startsWith('-') || raw.split(/[\\/]/).includes('..')) return null;
  const rel = relative(root, resolve(root, raw));
  if (!rel || isAbsolute(rel) || rel.startsWith('..')) return null;
  const path = normalize(rel).split(sep).join('/');
  return /^public\/(?:[A-Za-z0-9][A-Za-z0-9._-]*\/)*[A-Za-z0-9][A-Za-z0-9._-]*\.svg$/i.test(path) ? path : null;
}

/** The CSS width from `--width=<n>`, or null unless a whole number from 1 to MAX_WIDTH. */
export function cssWidth(arg) {
  const m = String(arg ?? '').match(/^--width=(\d{1,5})$/);
  const n = m ? Number(m[1]) : NaN;
  return Number.isInteger(n) && n >= 1 && n <= MAX_WIDTH ? n : null;
}

/** Every embedded raster: its index in the text, its format and its bytes. */
export function embeddedImages(svg) {
  return [...String(svg).matchAll(IMAGE)].map((m) => ({
    start: m.index + m[1].length + 1,
    end: m.index + m[0].length - 1,
    format: FORMATS[m[3].toLowerCase()],
    bytes: Buffer.from(m[4].replace(/\s+/g, ''), 'base64'),
  }));
}

/** The SVG with the n-th embedded raster replaced by `bytes` in `format`. */
export function replaceImage(svg, n, format, bytes) {
  const img = embeddedImages(svg)[n];
  if (!img) throw new Error(`No embedded image ${n}`);
  return `${svg.slice(0, img.start)}data:image/${format};base64,${bytes.toString('base64')}${svg.slice(img.end)}`;
}

/** PSNR in dB of two same-sized 8-bit buffers; Infinity when identical. */
export function psnr(a, b) {
  if (a.length !== b.length) throw new Error('Renders differ in size');
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += (a[i] - b[i]) ** 2;
  if (sum === 0) return Infinity;
  return 10 * Math.log10((255 * 255) / (sum / a.length));
}

/** The SVG rendered `px` pixels wide, as a PNG. */
export async function render(svg, px) {
  const buf = Buffer.from(svg);
  const { width } = await sharp(buf).metadata();
  const density = Math.min(2400, Math.ceil((72 * px) / Math.max(1, width ?? px)) + 1);
  return sharp(buf, { density }).resize({ width: px }).png().toBuffer();
}

/** The lower PSNR of two renders, flattened on white and on black, so a change in a see-through part counts. */
export async function compare(beforePng, afterPng) {
  const flat = (png, background) => sharp(png).flatten({ background }).removeAlpha().raw().toBuffer();
  const [w1, w2, b1, b2] = await Promise.all([flat(beforePng, '#ffffff'), flat(afterPng, '#ffffff'), flat(beforePng, '#000000'), flat(afterPng, '#000000')]);
  return Math.min(psnr(w1, w2), psnr(b1, b2));
}

/** The picture re-encoded in its own format, `width` pixels wide (its full width when null). */
export async function encode(bytes, format, width) {
  let img = sharp(bytes);
  if (width) img = img.resize({ width, kernel: 'lanczos3' });
  if (format === 'png') return img.png({ compressionLevel: 9, adaptiveFiltering: true, effort: 10 }).toBuffer();
  if (format === 'jpeg') return img.jpeg({ quality: 90, mozjpeg: true }).toBuffer();
  return img.webp({ quality: 90, effort: 6 }).toBuffer();
}

/**
 * Shrinks every embedded raster in `svg`, checked against a render
 * `cssPx * DENSITY` pixels wide. Returns the new SVG, the renders, the PSNR and
 * one line per picture; the SVG is unchanged when nothing smaller matched.
 */
export async function shrink(svg, cssPx, log = () => {}) {
  const px = cssPx * DENSITY;
  const images = embeddedImages(svg);
  if (!images.length) throw new Error('No PNG, JPEG or WebP embedded as a data: URI in this SVG: nothing to shrink.');
  const before = await render(svg, px);
  let current = svg;
  const pictures = [];
  for (let n = 0; n < images.length; n++) {
    const { bytes, format } = embeddedImages(current)[n];
    const meta = await sharp(bytes).metadata();
    const tries = [...new Set(SHARES.map((s) => Math.round(meta.width * s)).filter((w) => w >= 1 && w < meta.width)), null];
    let kept = null;
    for (const width of tries) {
      const next = await encode(bytes, format, width);
      if (next.length >= bytes.length) continue;
      const candidate = replaceImage(current, n, format, next);
      const score = await compare(before, await render(candidate, px));
      log(`Picture ${n + 1}: ${width ?? meta.width}px wide, ${next.length} bytes, PSNR ${score.toFixed(2)} dB`);
      if (score >= MIN_PSNR) {
        kept = { width: width ?? meta.width, height: Math.round((meta.height * (width ?? meta.width)) / meta.width), bytes: next.length };
        current = candidate;
        break;
      }
    }
    pictures.push(
      kept
        ? `Picture ${n + 1} (${format}): ${meta.width}x${meta.height}, ${bytes.length} bytes -> ${kept.width}x${kept.height}, ${kept.bytes} bytes`
        : `Picture ${n + 1} (${format}): ${meta.width}x${meta.height}, ${bytes.length} bytes, kept as it was (no smaller copy matched)`,
    );
  }
  const after = await render(current, px);
  return { svg: current, before, after, psnr: await compare(before, after), pictures, px };
}

/** Before and after side by side, one PNG, with a gap between them. */
export async function sideBySide(beforePng, afterPng) {
  const { width, height } = await sharp(beforePng).metadata();
  const gap = 16;
  return sharp({ create: { width: width * 2 + gap, height, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 1 } } })
    .composite([
      { input: beforePng, left: 0, top: 0 },
      { input: afterPng, left: width + gap, top: 0 },
    ])
    .png()
    .toBuffer();
}

async function main() {
  const args = process.argv.slice(2);
  const path = svgPath(args[0]);
  const width = cssWidth(args[1]);
  if (!path || !width || args.length !== 2) {
    console.error(`Give one .svg under public/ and --width=<the widest it is shown, in CSS pixels, 1 to ${MAX_WIDTH}>, and nothing else (#1080).`);
    process.exit(1);
  }
  if (!existsSync(path)) throw new Error(`${path} is not there`);
  const svg = readFileSync(path, 'utf8');
  const beforeBytes = statSync(path).size;
  console.log(`${path}: ${beforeBytes} bytes. Checked at ${width} CSS px, rendered ${width * DENSITY} px wide; a match is PSNR >= ${MIN_PSNR} dB on white and on black.`);
  const result = await shrink(svg, width, console.log);
  const dir = rendersDir(path);
  mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}/before.png`, result.before);
  writeFileSync(`${dir}/after.png`, result.after);
  writeFileSync(`${dir}/side-by-side.png`, await sideBySide(result.before, result.after));
  for (const line of result.pictures) console.log(line);
  const afterBytes = Buffer.byteLength(result.svg);
  if (result.svg === svg || afterBytes >= beforeBytes) {
    console.log(`Nothing written: no smaller copy of any picture matched. ${path} stays ${beforeBytes} bytes.`);
  } else {
    if (result.psnr < MIN_PSNR) throw new Error(`The whole render's PSNR is ${result.psnr.toFixed(2)} dB, under ${MIN_PSNR}: nothing written.`);
    writeFileSync(path, result.svg);
    console.log(`Wrote ${path}: ${beforeBytes} -> ${afterBytes} bytes (${((100 * afterBytes) / beforeBytes).toFixed(1)}%).`);
  }
  console.log(`Side-by-side check: PSNR ${Number.isFinite(result.psnr) ? result.psnr.toFixed(2) : 'inf'} dB (40 and over is not visible).`);
  console.log(`Renders: before ${dir}/before.png, after ${dir}/after.png, side by side ${dir}/side-by-side.png`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await main();
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  }
}
