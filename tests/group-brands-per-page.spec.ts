import { test, expect } from '@playwright/test';

// #1108: live's Group Brands show a different Modern link and different lines
// on Who We Are, Our Network and What We Do, copied page by page (the
// Project Manager's reading of live, 9 Dec 2026). Our Network's Discover Work
// line adds the "A" live is missing (a live typo, in docs/changes-from-live.md).
const whoWeAre = {
  Modern: ['https://modernworldwide.co/', 'A dedicated in-house creative studio that playfully challenges tradition.'],
  'The Sybarite': ['https://thesybarite.co/', 'A luxury experience, lifestyle and media company, providing high-end experiences and inspiring content.'],
  'Discover Work': ['https://discoverwork.io/', 'A values-driven recruitment platform that connects candidates and employers through shared purpose and cultural fit.'],
};

const pages: { path: string; brands: Record<string, string[]>; order?: string[] }[] = [
  { path: '/who-we-are/', brands: whoWeAre },
  { path: '/who-we-are/network/', brands: whoWeAre },
  // #1125: the Pillar pages show Who We Are's set, Hybrid Workforce with
  // Discover Work before The Sybarite (live's text.mjs, 9 Dec 2026).
  { path: '/services/marketing-engine/', brands: whoWeAre },
  { path: '/services/digital-transformation/', brands: whoWeAre },
  { path: '/services/investment-impact-transformation/', brands: whoWeAre },
  { path: '/services/hybrid-workforce/', brands: whoWeAre, order: ['Modern', 'Discover Work', 'The Sybarite'] },
  {
    path: '/what-we-do/',
    brands: {
      Modern: ['https://www.moderncreative.studio/', 'A creative studio combining insight, ideation, production, media activation, and project management to deliver clear, high-quality work.'],
      'The Sybarite': ['https://thesybarite.co/', 'A luxury experience, lifestyle, and media company delivering curated experiences, premium content, and strategic communications.'],
      'Discover Work': ['https://discoverwork.io/', 'A values-driven recruitment platform connecting candidates and employers through shared purpose and stronger cultural fit.'],
    },
  },
];

for (const { path, brands, order } of pages) {
  test(`${path} shows live's Group Brands links and lines for that page`, async ({ page }) => {
    await page.goto(path);
    const band = page.locator('[data-component="section-brands"]');
    const cards = band.locator('article');
    await expect(cards).toHaveCount(Object.keys(brands).length);
    await expect(cards.getByRole('heading')).toHaveText(order ?? Object.keys(brands));
    for (const [name, [href, line]] of Object.entries(brands)) {
      const card = band.locator('article', { has: page.getByRole('heading', { name, exact: true }) });
      await expect(card).toHaveCount(1);
      await expect(card.getByRole('link', { name: new RegExp(`^visit website of ${name} \\(opens in a new tab\\)`) })).toHaveAttribute('href', href);
      await expect(card.getByText(line, { exact: true })).toHaveCount(1);
    }
  });
}
