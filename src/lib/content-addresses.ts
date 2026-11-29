// The address each content file is served at, for the tests and scripts that
// visit every page built from content (not used by the site itself).
// A file's path inside its collection folder is its address under the
// folder's prefix: blog/news/foo.md is /news/foo/, services/<pillar>/foo.md
// is /services/<pillar>/foo/. Team Members and Offices have no pages.
import { readdirSync } from 'node:fs';

const CONTENT = new URL('../content/', import.meta.url);

const COLLECTION_PREFIXES = {
  blog: '',
  pages: '',
  'case-studies': '/case-studies',
  industries: '/industries',
  podcasts: '/podcasts',
  webinars: '/webinars',
  reports: '/reports',
  pillars: '/services',
  services: '/services',
} as const;

export type ContentCollection = keyof typeof COLLECTION_PREFIXES;

/** Every content file (or those in the collections named), by the address it is served at. */
export function contentFiles(...collections: ContentCollection[]): Map<string, URL> {
  const chosen = collections.length > 0 ? collections : (Object.keys(COLLECTION_PREFIXES) as ContentCollection[]);
  const files = new Map<string, URL>();
  for (const collection of chosen) {
    // Playwright doesn't type-check, and a misspelt name would quietly test nothing.
    if (!(collection in COLLECTION_PREFIXES)) throw new Error(`No content collection "${collection}"`);
    const dir = new URL(`${collection}/`, CONTENT);
    for (const file of readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.md'))) {
      files.set(`${COLLECTION_PREFIXES[collection]}/${file.replace(/\.md$/, '')}/`, new URL(file, dir));
    }
  }
  return files;
}
