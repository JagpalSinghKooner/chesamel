// Photos at the size they are shown (#220). Live's uploads sit under
// public/wp-content/uploads at upload size (often 1 to 3 MB). A Component
// that shows one passes its path here with `sizes`, the widths it takes on
// screen (the <img> sizes attribute), and `widest`, the widest it is ever
// shown in CSS pixels. It gets back WebPs made by Astro's image pipeline
// (astro:assets) on a short ladder of widths up to twice `widest` (for sharp
// screens), never wider than the upload, so the browser fetches the smallest
// that fills the space and the photo looks the same. The original stays where
// it was, so its old address still answers.
//
// Anything that isn't a raster upload (an SVG, a GIF, a path outside the
// uploads, a file that isn't there) comes back as it was.
import { getImage } from 'astro:assets';
import type { ImageMetadata } from 'astro';

// Lazy: only the uploads a page shows are read. Every upload the glob names
// is also copied into _astro by the bundler; scripts/prune-originals.ts
// deletes the copies no page uses once the build is done.
const uploads = import.meta.glob<{ default: ImageMetadata }>('../../public/wp-content/uploads/**/*.{png,jpg,jpeg,webp,PNG,JPG,JPEG}');

// The widths each photo is made at, in pixels.
const LADDER = [320, 480, 640, 960, 1280, 1920, 2560];

export interface Photo {
  src: string;
  srcset?: string;
  sizes?: string;
}

export async function servePhoto(src: string, sizes: string, widest: number): Promise<Photo> {
  const load = uploadFor(src);
  if (!load) return { src };
  const { default: meta } = await load();
  const top = Math.min(widest * 2, meta.width);
  const widths = [...new Set([...LADDER.filter((w) => w < top), top])];
  const image = await getImage({ src: meta, widths, sizes, format: 'webp' });
  // The fallback src is the step nearest `widest`, for a browser without srcset.
  const fallback = image.srcSet.values.find((v) => v.transform.width && v.transform.width >= Math.min(widest, meta.width));
  return { src: fallback?.url ?? image.src, srcset: image.srcSet.attribute, sizes };
}

function uploadFor(src: string) {
  const path = src.split(/[?#]/)[0];
  if (!path.startsWith('/wp-content/uploads/')) return undefined;
  return uploads[`../../public${safeDecode(path)}`] ?? uploads[`../../public${path}`];
}

function safeDecode(path: string) {
  try {
    return decodeURI(path);
  } catch {
    return path;
  }
}
