// Copies the <title>, meta description and share image (og:image) live
// chesamel.com renders for each page into this repo, so search rankings and
// social cards survive the move (#54).
//
//   npm run seo:live   (one request at a time; about 40 minutes, live is slow)
//
// Every page address in urls/inventory.json (after urls/decisions.json) is
// fetched in turn. A page with a content file gets `seoTitle`,
// `seoDescription` and `seoImage` in its frontmatter; a page without one (the
// homepage, the listings) gets an entry in src/data/page-seo.json. Content
// Editors edit them there afterwards (#15). Where live has none, none is
// written and the page falls back (src/lib/seo.ts).
//
// Share images are self-hosted: any live og:image not yet in public/ is
// downloaded to the same path, so nothing links to the old site.

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { decodeEntities } from './import-wordpress/wxr.ts';
import { applyDecisions, type InventoryEntry, type Decision } from '../tests/url-parity/parity.ts';

const ORIGIN = 'https://chesamel.com';
const HEADERS = { 'user-agent': 'chesamel-seo-script' };
const PAUSE_MS = 500;
const CONTENT = new URL('../src/content/', import.meta.url);
const PUBLIC = new URL('../public/', import.meta.url);
const PAGE_SEO = new URL('../src/data/page-seo.json', import.meta.url);

// Where each collection's files are served: <prefix>/<file path>/.
const COLLECTION_PREFIXES: Record<string, string> = {
  blog: '',
  pages: '',
  'case-studies': '/case-studies',
  industries: '/industries',
  podcasts: '/podcasts',
  webinars: '/webinars',
  reports: '/reports',
  pillars: '/services',
  services: '/services',
};

interface LiveHead {
  title?: string;
  description?: string;
  // The share image's path on this site, such as /wp-content/uploads/….
  image?: string;
}

const readJson = <T>(path: string): T => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));

function pageAddresses(): string[] {
  const inventory = readJson<InventoryEntry[]>('../urls/inventory.json');
  const decisions = readJson<Decision[]>('../urls/decisions.json');
  return applyDecisions(inventory, decisions)
    .filter((entry) => entry.expect === 'page')
    .map((entry) => entry.path);
}

// Every content file (or those in the collections named), by the address it is served at.
export function contentFiles(...collections: string[]): Map<string, URL> {
  const files = new Map<string, URL>();
  for (const [collection, prefix] of Object.entries(COLLECTION_PREFIXES)) {
    if (collections.length > 0 && !collections.includes(collection)) continue;
    const dir = new URL(`${collection}/`, CONTENT);
    for (const file of readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.md'))) {
      files.set(`${prefix}/${file.replace(/\.md$/, '')}/`, new URL(file, dir));
    }
  }
  return files;
}

const clean = (text: string) => decodeEntities(text).replace(/\s+/g, ' ').trim() || undefined;

function attributes(tag: string): Record<string, string> {
  const found: Record<string, string> = {};
  for (const [, name, , double, single] of tag.matchAll(/([\w:-]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) {
    found[name.toLowerCase()] = double ?? single;
  }
  return found;
}

// Live's head as written: the og:image is still live's full URL.
export function readHead(html: string): { title?: string; description?: string; ogImage?: string } {
  const end = html.search(/<\/head>/i);
  const head = end === -1 ? html : html.slice(0, end);
  const metas = [...head.matchAll(/<meta\b[^>]*>/gi)].map(([tag]) => attributes(tag));
  const content = (match: (meta: Record<string, string>) => boolean) => {
    const value = metas.find(match)?.content;
    return value === undefined ? undefined : clean(value);
  };
  const title = head.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
  return {
    title: title === undefined ? undefined : clean(title),
    description: content((m) => m.name?.toLowerCase() === 'description'),
    ogImage: content((m) => m.property === 'og:image'),
  };
}

// Live's share image as a path on this site, downloaded into public/ if it
// isn't there yet. Images hosted anywhere but live are left out.
async function selfHosted(ogImage: string | undefined): Promise<string | undefined> {
  if (!ogImage) return undefined;
  const url = new URL(ogImage, ORIGIN);
  if (url.origin !== ORIGIN) return undefined;
  const path = decodeURI(url.pathname);
  const file = new URL(`.${path}`, PUBLIC);
  if (!existsSync(file)) {
    const res = await fetch(url, { headers: HEADERS });
    if (!res.ok) {
      console.warn(`${path}: live answered ${res.status}; not used`);
      return undefined;
    }
    mkdirSync(dirname(fileURLToPath(file)), { recursive: true });
    writeFileSync(file, Buffer.from(await res.arrayBuffer()));
    console.log(`Downloaded ${path}`);
  }
  return path;
}

// Live's head for one address; empty when live doesn't serve it as a page
// (such as the posts that redirect to their own image, urls/decisions.json).
async function fetchHead(path: string): Promise<LiveHead> {
  const res = await fetch(ORIGIN + encodeURI(path), { headers: HEADERS, redirect: 'manual' });
  if (res.status !== 200) {
    console.warn(`${path}: live answered ${res.status}`);
    return {};
  }
  const { ogImage, ...text } = readHead(await res.text());
  return { ...text, image: await selfHosted(ogImage) };
}

// Replaces the frontmatter's SEO lines with live's values. Each is one line,
// a JSON string, which YAML reads as a double-quoted string.
export function withSeo(markdown: string, seo: LiveHead): string {
  const end = markdown.indexOf('\n---', 3);
  const lines = markdown
    .slice(0, end)
    .split('\n')
    .filter((line) => !/^(description|seoTitle|seoDescription|seoImage):/.test(line));
  if (seo.title) lines.push(`seoTitle: ${JSON.stringify(seo.title)}`);
  if (seo.description) lines.push(`seoDescription: ${JSON.stringify(seo.description)}`);
  if (seo.image) lines.push(`seoImage: ${JSON.stringify(seo.image)}`);
  return lines.join('\n') + markdown.slice(end);
}

async function main() {
  const files = contentFiles();
  const pageSeo: Record<string, LiveHead> = {};
  const missing = { title: [] as string[], description: [] as string[], image: [] as string[] };

  for (const path of pageAddresses()) {
    const live = await fetchHead(path);
    await pause(PAUSE_MS);
    for (const key of ['title', 'description', 'image'] as const) if (!live[key]) missing[key].push(path);

    const file = files.get(path);
    if (file) writeFileSync(file, withSeo(readFileSync(file, 'utf8'), live));
    else pageSeo[path] = live;
  }

  writeFileSync(PAGE_SEO, JSON.stringify(pageSeo, null, 2) + '\n');

  for (const [key, paths] of Object.entries(missing)) console.log(`\nNo ${key} on live (${paths.length}):`, paths);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
