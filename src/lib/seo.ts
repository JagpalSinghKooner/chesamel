// Each page's <title>, meta description and share image (#54). They copy what
// live chesamel.com renders, held in the content's `seoTitle`,
// `seoDescription` and `seoImage` or, for pages without a content file, in
// src/data/page-seo.json (both written by `npm run seo:live`). Where live has
// none, the title is the item's own with " | Chesamel", the description the
// first 155 characters of its own text, cut at a word, and the image its hero
// or card image (then the site's, in Seo.astro).

import type { CollectionEntry, CollectionKey } from 'astro:content';
import { excerpt } from '../content/insight-items';
import { pageTitle } from '../content/paging';
import { siteName } from '../data/seo';
import pageSeo from '../data/page-seo.json';
import type { Trail } from '../components/lib/trails';
import type { ShareImage } from './share-image';
import type { Node } from './structured-data';

export interface Meta {
  title: string;
  description: string;
  // A path in public/.
  image?: string;
}

// What a page hands Base.astro for its Seo Component.
export interface SeoProps extends Meta {
  // `article` for Insights.
  type?: 'website' | 'article';
  // The trail the page's Breadcrumb shows (trails.ts).
  breadcrumb?: Trail;
  // The page's own JSON-LD nodes, built from the canonical address and share
  // image Seo resolves, so the two can never drift apart.
  schema?: (page: { url: string; image: ShareImage }) => Node[];
  // Every language version of this page, this one included, for hreflang (#14).
  alternates?: { lang: string; href: string }[];
  // False for a page served at no address of its own, such as the 404 page:
  // it then names no URL anywhere.
  hasAddress?: boolean;
}

export type SeoEntry = CollectionEntry<Exclude<CollectionKey, 'team' | 'offices'>>;

const DESCRIPTION_LENGTH = 155;

// The text an item's fallback description is cut from.
function ownText(entry: SeoEntry): string {
  switch (entry.collection) {
    case 'caseStudies':
      return entry.data.excerpt;
    case 'industries':
      return entry.data.subtitle;
    case 'pages':
    case 'pillars':
    case 'services':
      return entry.data.hero.paragraphs[0] ?? entry.data.hero.subtitle ?? entry.body ?? '';
    default:
      return entry.body ?? '';
  }
}

// The item's own hero or card image, if it has one.
function ownImage(entry: SeoEntry): string | undefined {
  switch (entry.collection) {
    case 'blog':
      return entry.data.hero?.src;
    case 'industries':
      return entry.data.card.image.src;
    case 'caseStudies':
    case 'podcasts':
    case 'webinars':
    case 'reports':
      return entry.data.image?.src;
  }
}

export function entryMeta(entry: SeoEntry): Meta {
  const { title, seoTitle, seoDescription, seoImage } = entry.data;
  return {
    title: seoTitle ?? `${title} | ${siteName}`,
    description: seoDescription ?? (excerpt(ownText(entry), DESCRIPTION_LENGTH) || title),
    image: seoImage ?? ownImage(entry),
  };
}

// A page without a content file, such as the homepage or a listing.
export function pageMeta(path: keyof typeof pageSeo): Meta {
  return pageSeo[path];
}

// Page 2 onwards of a paged listing: "…, page 2 of 34", so no two pages
// share a title or description.
export function pagedMeta(meta: Meta, current: number, last: number): Meta {
  if (current === 1) return meta;
  return { ...meta, title: pageTitle(meta.title, current, last), description: `${meta.description} Page ${current} of ${last}.` };
}
