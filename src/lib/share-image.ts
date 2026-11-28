// Full addresses and image sizes for what the Seo Component shares (#54).
// Social cards and structured data want an image's width and height, so they
// are read from the file in public/ at build time.

import { join } from 'node:path';
import sharp from 'sharp';

// A site address as a full URL on https://chesamel.com (astro.config.mjs).
export const absolute = (path: string) => new URL(path, import.meta.env.SITE).href;

export interface ShareImage {
  url: string;
  width: number;
  height: number;
}

const sizes = new Map<string, Promise<ShareImage>>();

async function measure(src: string): Promise<ShareImage> {
  // Builds run from the repo root (src/content/in-public.ts).
  const { width, height } = await sharp(join(process.cwd(), 'public', decodeURI(src))).metadata();
  return { url: absolute(src), width, height };
}

// The image at `src` in public/, measured once per build.
export function shareImage(src: string): Promise<ShareImage> {
  if (!sizes.has(src)) sizes.set(src, measure(src));
  return sizes.get(src)!;
}
