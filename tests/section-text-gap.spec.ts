import { expect, test } from '@playwright/test';

// #297: the text under a stacked Section heading sits as far under it as
// live's. Live pads most stacked h2s 2vw at the bottom, up to 40px ("Our
// delivery models": 7.8px at 390px, 28.8px at 1440px, 40px at 2560px);
// "+ Join us" stops at 24px; "Key industries" is 24px, an Industry's "Related
// Posts" 0, and the Insights and case study bands keep 16px. Values read on
// chesamel.com with Playwright, 5 Dec 2026.
const section = (w: number) => Math.min(w * 0.02, 40);
const join = (w: number) => Math.min(w * 0.02, 24);

const cases: { path: string; heading: string; gap: (w: number) => number }[] = [
  { path: '/services/marketing-engine/', heading: 'Our delivery models', gap: section },
  { path: '/services/ai-machine-learning/', heading: 'Our solutions approach', gap: section },
  { path: '/what-we-do/', heading: '+ Why Us', gap: section },
  { path: '/what-we-do/', heading: 'How we deliver solutions', gap: section },
  { path: '/culture/', heading: 'Our values', gap: section },
  { path: '/careers/', heading: 'Our Culture', gap: section },
  { path: '/who-we-are/', heading: '+ Join us', gap: join },
  { path: '/industries/', heading: 'Key industries', gap: () => 24 },
  { path: '/industries/finance/', heading: 'Related Posts', gap: () => 0 },
  { path: '/services/marketing-engine/', heading: 'Explore our Related Case Studies', gap: () => 16 },
  { path: '/what-we-do/', heading: 'Our Group Brands', gap: () => 30 },
];

for (const width of [390, 768, 1024, 1440, 1920, 2560]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
    for (const { path, heading, gap } of cases) {
      test(`${path} "${heading}" text sits live's gap under the heading`, async ({ page }) => {
        await page.goto(path);
        const measured = await page.evaluate((name) => {
          const h = [...document.querySelectorAll('hgroup h2')].find((e) => (e.textContent ?? '').replace(/\s+/g, ' ').trim().startsWith(name));
          if (!h) return null;
          const p = h.nextElementSibling!;
          return p.getBoundingClientRect().top - h.getBoundingClientRect().bottom;
        }, heading);
        expect(measured, `no "${heading}" heading with text`).not.toBeNull();
        expect(measured!).toBeCloseTo(gap(width), 0);
      });
    }
  });
}
