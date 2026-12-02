// SEO parity (#71, built by #90): Team Member addresses, live's sitemap
// address and the root copies of 3 news items answer 301, and News Posts are
// news articles for search engines while Blog Posts stay blog posts.
import { test, expect, type APIRequestContext } from '@playwright/test';

async function redirect(request: APIRequestContext, path: string) {
  const response = await request.get(path, { maxRedirects: 0 });
  return { status: response.status(), location: response.headers()['location'] ?? null };
}

const REDIRECTS: [string, string][] = [
  ['/team-members/anyone/', '/who-we-are/our-team/'],
  ['/team-members/__trashed-6/', '/who-we-are/our-team/'],
  ['/sitemap_index.xml', '/sitemap-index.xml'],
  ['/augmented-reality-bridging-imagination-with-the-everyday/', '/news/augmented-reality-bridging-imagination-with-the-everyday/'],
  ['/how-do-we-close-the-skills-gap-in-the-workplace-stemsteamday/', '/news/closing-the-steam-skills-gap-in-the-workplace/'],
  ['/mental-health-in-the-workplace/', '/news/mental-health-in-the-workplace/'],
];

for (const [from, to] of REDIRECTS) {
  test(`${from} answers 301 to ${to}`, async ({ request }) => {
    expect(await redirect(request, from)).toEqual({ status: 301, location: to });
  });
}

async function types(request: APIRequestContext, path: string): Promise<string[]> {
  const response = await request.get(path);
  expect(response.status(), path).toBe(200);
  const json = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(await response.text());
  expect(json, path).not.toBeNull();
  return (JSON.parse(json![1])['@graph'] as { '@type': string }[]).map((node) => node['@type']);
}

test('a News Post is a NewsArticle, not a BlogPosting', async ({ request }) => {
  const found = await types(request, '/news/mental-health-in-the-workplace/');
  expect(found).toContain('NewsArticle');
  expect(found).not.toContain('BlogPosting');
});

test('a Blog Post stays a BlogPosting', async ({ request }) => {
  const found = await types(request, '/mental-health-at-work/');
  expect(found).toContain('BlogPosting');
  expect(found).not.toContain('NewsArticle');
});
