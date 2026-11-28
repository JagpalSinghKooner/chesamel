// Field definitions the content schemas share.

import { z } from 'astro/zod';
import { inPublic } from './in-public';

// Required text: not empty once trimmed.
export const text = z.string().trim().min(1);

export const date = z.coerce.date().refine((d) => !Number.isNaN(d.getTime()), 'Not a valid date');

// An image's address in public/; a missing file fails the build.
const publicImage = z.string().refine(inPublic, 'Image not found in public/');

export const image = z.object({ src: publicImage, alt: z.string() });

// A country as its ISO 3166-1 code, such as GB, which search engines read.
export const countryCode = z.string().regex(/^[A-Z]{2}$/, 'An ISO country code, such as GB');

// The <title>, meta description and share image live renders, copied by
// `npm run seo:live` (#54). Without them the page's own title, text and image
// stand in (src/lib/seo.ts).
export const seo = {
  seoTitle: text.optional(),
  seoDescription: text.optional(),
  seoImage: publicImage.optional(),
};
