// What search engines, social cards and AI assistants read (#54): every page's
// title, description, canonical, Open Graph, Twitter card and JSON-LD; the
// SEO fields rendered from the content; robots.txt and llms.txt.
import { readFileSync } from 'node:fs';
import { test, expect, type Page, type APIRequestContext } from '@playwright/test';
import { pages } from './pages';
import { contentFiles } from '../src/lib/content-addresses';
import { isNoindex } from '../src/noindex.mjs';
import pageSeo from '../src/data/page-seo.json' with { type: 'json' };

const SITE = 'https://chesamel.com';
// The 404 page is served at every unknown address, so it names none.
const ADDRESSLESS = ['/404'];

const blogAddresses = [...contentFiles('blog').keys()];

// The properties each JSON-LD type must carry. Google's required properties,
// plus the ones the ticket names.
const REQUIRED: Record<string, string[]> = {
  Organization: ['name', 'url', 'logo', 'sameAs', 'address'],
  WebSite: ['name', 'url', 'publisher'],
  WebPage: ['url', 'name', 'description', 'isPartOf', 'primaryImageOfPage'],
  BreadcrumbList: ['itemListElement'],
  BlogPosting: ['headline', 'description', 'image', 'datePublished', 'dateModified', 'publisher'],
  NewsArticle: ['headline', 'description', 'image', 'datePublished', 'dateModified', 'publisher'],
  Article: ['headline', 'description', 'image', 'datePublished', 'dateModified', 'publisher'],
  JobPosting: ['title', 'description', 'datePosted', 'hiringOrganization', 'employmentType'],
  PodcastEpisode: ['name', 'url', 'datePublished', 'partOfSeries'],
  VideoObject: ['name', 'description', 'thumbnailUrl', 'uploadDate', 'embedUrl'],
  Person: ['name', 'jobTitle', 'worksFor'],
  Service: ['name', 'description', 'provider'],
};

// The JSON-LD type a page must hold, beyond the ones every page has.
function mainType(path: string): string | undefined {
  // News Posts are news articles (#71); other Blog Posts stay blog posts.
  if (blogAddresses.includes(path)) return path.startsWith('/news/') ? 'NewsArticle' : 'BlogPosting';
  if (/^\/(case-studies|reports)\/[^/]+\/$/.test(path)) return 'Article';
  if (/^\/careers\/[^/]+\/$/.test(path)) return 'JobPosting';
  if (/^\/podcasts\/[^/]+\/$/.test(path)) return 'PodcastEpisode';
  if (/^\/webinars\/[^/]+\/$/.test(path)) return 'VideoObject';
  if (path === '/who-we-are/our-team/') return 'Person';
  if (path.startsWith('/services/')) return 'Service';
}

// Insights are the pages whose main node is a story.
const INSIGHT_TYPES = ['BlogPosting', 'NewsArticle', 'Article', 'PodcastEpisode', 'VideoObject'];
const isInsight = (path: string) => INSIGHT_TYPES.includes(mainType(path) ?? '');

// Present and, for text or a list, not empty.
const filled = (value: unknown) => value !== undefined && value !== null && value !== '' && !(Array.isArray(value) && value.length === 0);

type Node = Record<string, unknown> & { '@type': string };

// The head of a page's HTML, read by the browser's own parser.
async function headOf(page: Page, html: string) {
  return page.evaluate((html) => {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const meta = (key: string) => doc.querySelector(`meta[name="${key}"], meta[property="${key}"]`)?.getAttribute('content') ?? null;
    return {
      title: doc.title,
      description: meta('description'),
      robots: meta('robots'),
      canonical: doc.querySelector('link[rel="canonical"]')?.getAttribute('href') ?? null,
      og: Object.fromEntries([...doc.querySelectorAll('meta[property^="og:"]')].map((m) => [m.getAttribute('property'), m.getAttribute('content')])),
      twitterCard: meta('twitter:card'),
      jsonLd: [...doc.querySelectorAll('script[type="application/ld+json"]')].map((s) => s.textContent ?? ''),
      breadcrumb: [...doc.querySelectorAll('nav[aria-label="Breadcrumb"] [data-slot="breadcrumb-item"]')].map((item) => ({
        label: item.textContent!.trim(),
        href: item.querySelector('a')?.getAttribute('href') ?? null,
      })),
    };
  }, html);
}

async function html(request: APIRequestContext, path: string) {
  const response = await request.get(path);
  expect(response.status(), path).toBe(200);
  return response.text();
}

async function sitemapPaths(request: APIRequestContext): Promise<string[]> {
  const locs = async (path: string) => [...(await html(request, path)).matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname);
  return (await Promise.all((await locs('/sitemap-index.xml')).map(locs))).flat();
}

test.describe.configure({ mode: 'parallel' });

for (const path of [...new Set([...pages, ...blogAddresses])]) {
  test(`${path} has its title, description, canonical, social tags and JSON-LD`, async ({ page, request }) => {
    const head = await headOf(page, await html(request, path));
    const hasAddress = !ADDRESSLESS.includes(path);
    const url = SITE + path;

    expect(head.title).not.toBe('');
    expect(head.description).toBeTruthy();
    if (isNoindex(path)) {
      expect(head.robots).toBe('noindex');
      expect(head.canonical).toBeNull();
    } else {
      expect(head.robots).toBeNull();
      expect(head.canonical).toBe(url);
    }
    expect(head.og['og:url'] ?? null).toBe(hasAddress ? url : null);

    expect(head.og['og:title']).toBe(head.title);
    expect(head.og['og:description']).toBe(head.description);
    expect(head.og['og:site_name']).toBe('Chesamel');
    expect(head.og['og:locale']).toBe('en_GB');
    expect(head.og['og:type']).toBe(isInsight(path) ? 'article' : 'website');
    expect(head.twitterCard).toBe('summary_large_image');
    const image = new URL(head.og['og:image']!);
    expect(image.origin).toBe(SITE);
    expect((await request.head(image.pathname)).status(), image.pathname).toBe(200);
    expect(Number(head.og['og:image:width'])).toBeGreaterThan(0);
    expect(Number(head.og['og:image:height'])).toBeGreaterThan(0);

    expect(head.jsonLd).toHaveLength(1);
    const ld = JSON.parse(head.jsonLd[0]);
    expect(ld['@context']).toBe('https://schema.org');
    const nodes: Node[] = ld['@graph'];
    const types = nodes.map((n) => n['@type']);
    expect(types).toEqual(expect.arrayContaining(hasAddress ? ['Organization', 'WebSite', 'WebPage'] : ['Organization', 'WebSite']));
    if (!hasAddress) expect(JSON.stringify(ld)).not.toContain(url);
    const type = mainType(path);
    if (type) expect(types).toContain(type);
    for (const node of nodes) {
      for (const property of REQUIRED[node['@type']] ?? []) expect(filled(node[property]), `${node['@type']}.${property}`).toBe(true);
    }
    const job = nodes.find((n) => n['@type'] === 'JobPosting');
    if (job) {
      expect(filled(job.jobLocation) || job.jobLocationType === 'TELECOMMUTE').toBe(true);
      const country = (job.jobLocation as { address?: { addressCountry?: string } } | undefined)?.address?.addressCountry;
      if (country) expect(country).toMatch(/^[A-Z]{2}$/);
    }

    // The BreadcrumbList repeats the breadcrumb the page shows, step for step.
    const breadcrumb = nodes.find((n) => n['@type'] === 'BreadcrumbList');
    const listed = (breadcrumb?.itemListElement ?? []) as { position: number; name: string; item: string }[];
    expect(listed).toEqual(
      head.breadcrumb.map((step, i) => ({ '@type': 'ListItem', position: i + 1, name: step.label, item: step.href ? SITE + step.href : url })),
    );
  });
}

// Pages allowed to share a description for now. On live, the Financial
// Services Series carries the Wembley Case Study's excerpt word for word, and
// neither has a meta description, so both fall back to the same text. The
// content team will write its own summary (docs/content-team/content-fixes.md);
// Project Manager, #54.
const SHARED_DESCRIPTIONS = [['/case-studies/google-financial-services-series/', '/case-studies/google-partnership-kickstart-2026-wembley/']];

test('every page in the sitemap has a title and description of its own', async ({ page, request }) => {
  const paths = await sitemapPaths(request);
  const heads = await Promise.all(paths.map(async (path) => ({ path, ...(await headOf(page, await html(request, path))) })));
  const shared = (key: 'title' | 'description') => {
    const seen = new Map<string, string[]>();
    for (const head of heads) seen.set(head[key] ?? '', [...(seen.get(head[key] ?? '') ?? []), head.path]);
    return [...seen].filter(([value, paths]) => !value || paths.length > 1).map(([, paths]) => paths.sort());
  };
  expect(shared('title')).toEqual([]);
  expect(shared('description')).toEqual(SHARED_DESCRIPTIONS);
  for (const head of heads) expect(head.canonical, head.path).toBe(SITE + head.path);
});

// `npm run seo:live` writes live's values into the content's frontmatter and
// src/data/page-seo.json; this proves every page renders what those hold.
test('every page renders the SEO title, description and image its content holds', async ({ page, request }) => {
  const held: [string, { title?: string; description?: string; image?: string }][] = Object.entries(pageSeo);
  for (const [path, file] of contentFiles()) {
    const frontmatter = readFileSync(file, 'utf8');
    const field = (name: string) => {
      const value = frontmatter.match(new RegExp(`^${name}: (.*)$`, 'm'))?.[1];
      return value === undefined ? undefined : (JSON.parse(value) as string);
    };
    held.push([path, { title: field('seoTitle'), description: field('seoDescription'), image: field('seoImage') }]);
  }
  expect(held.filter(([, seo]) => seo.title).length).toBeGreaterThan(300);

  for (const [path, seo] of held) {
    const head = await headOf(page, await html(request, path));
    if (seo.title) expect(head.title, path).toBe(seo.title);
    if (seo.description) expect(head.description, path).toBe(seo.description);
    if (seo.image) expect(head.og['og:image'], path).toBe(SITE + encodeURI(seo.image));
  }
});

test('robots.txt lets every crawler in, AI crawlers by name, and lists the sitemap', async ({ request }) => {
  const robots = await html(request, '/robots.txt');
  expect(robots).not.toMatch(/Disallow:\s*\S/);
  for (const agent of ['*', 'GPTBot', 'ClaudeBot', 'PerplexityBot', 'Google-Extended']) {
    expect(robots).toContain(`User-agent: ${agent}\nAllow: /`);
  }
  expect(robots).toContain(`Sitemap: ${SITE}/sitemap-index.xml`);
});

test('llms.txt lists the key pages, each with a summary, by section', async ({ request }) => {
  const llms = await html(request, '/llms.txt');
  expect(llms).toMatch(/^# Chesamel\n\n> \S/);
  for (const section of ['Services', 'Insights', 'Case Studies', 'Company']) expect(llms).toContain(`\n## ${section}\n`);

  const links = [...llms.matchAll(/^- \[([^\]]+)\]\(([^)]+)\): (.+)$/gm)];
  expect(links.length).toBeGreaterThan(50);
  for (const [, , href] of links) {
    expect(href.startsWith(`${SITE}/`), href).toBe(true);
    expect((await request.get(new URL(href).pathname)).status(), href).toBe(200);
  }
  // Every list line is a link with its summary.
  expect(llms.split('\n').filter((line) => line.startsWith('- '))).toHaveLength(links.length);
});
