// Photos in Markdown bodies at the size they are shown (#888, following #220).
//
// A body's photo is written as live's upload address, `/wp-content/uploads/…`,
// which Astro serves as it is, at upload size. Astro's image pipeline
// (astro:assets) only handles a Markdown image whose address is a path
// relative to the Markdown file, so two steps, both in astro.config.mjs:
//
// 1. `markdownPhotos` (Markdown) points each raster upload that exists under
//    public/ at its file, relative to the Markdown file, before Astro collects
//    the body's images.
// 2. `markdownPhotoSizes` (HTML) asks for WebPs on the same ladder of widths
//    servePhoto() uses (src/lib/photo-widths.ts), with `sizes`, the column a
//    body is shown in (as the Figure atom's).
//
// Astro then makes the WebPs, never wider than the upload, and gives the <img>
// its src, srcset, sizes, width and height. Anything else (an SVG, a GIF, a
// remote image, an address outside the uploads, a file that isn't there) is
// left as it was. The original stays under public/, so its old address still
// answers.
import { existsSync } from 'node:fs';
import { dirname, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineHastPlugin, defineMdastPlugin } from 'satteri';
import { photoWidths } from './photo-widths.ts';

const PUBLIC = fileURLToPath(new URL('../../public/', import.meta.url));
const RASTER = /\.(png|jpe?g|webp)$/i;
const UPLOADS = '/wp-content/uploads/';

// The column a body is shown in: as the Figure atom's.
export const BODY_SIZES = '(min-width: 1024px) 900px, 100vw';
export const BODY_WIDEST = 1024;

/** The upload's path relative to the Markdown file at `from`, or undefined to leave the address as it is. */
export function uploadPath(url: string, from: string, exists: (path: string) => boolean = existsSync): string | undefined {
  const path = url.split(/[?#]/)[0];
  if (!path.startsWith(UPLOADS) || !RASTER.test(path)) return undefined;
  let decoded: string;
  try {
    decoded = decodeURI(path);
  } catch {
    return undefined;
  }
  const file = PUBLIC + decoded.slice(1).split('/').join(sep);
  if (!exists(file)) return undefined;
  const rel = relative(dirname(from), file).split(sep).join('/');
  return encodeURI(rel.startsWith('.') ? rel : `./${rel}`);
}

/** Whether an <img>'s src is one `markdownPhotos` pointed at an upload. */
export function isUploadPath(src: string): boolean {
  return src.startsWith('.') && decodeSafe(src).includes(`/public${UPLOADS}`) && RASTER.test(src);
}

function decodeSafe(src: string) {
  try {
    return decodeURI(src);
  } catch {
    return src;
  }
}

export const markdownPhotos = defineMdastPlugin({
  name: 'markdown-photos',
  image(node, ctx) {
    if (!ctx.fileURL || !node.url) return;
    const path = uploadPath(node.url, fileURLToPath(ctx.fileURL));
    if (path) ctx.setField(node, 'url', path);
  },
});

export const markdownPhotoSizes = defineHastPlugin({
  name: 'markdown-photo-sizes',
  element: {
    filter: ['img'],
    visit(node, ctx) {
      const src = node.properties?.src;
      if (typeof src !== 'string' || !isUploadPath(src)) return;
      ctx.setProperty(node, 'format', 'webp');
      ctx.setProperty(node, 'widths', photoWidths(BODY_WIDEST));
      ctx.setProperty(node, 'sizes', BODY_SIZES);
    },
  },
});
