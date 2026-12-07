import { expect, test } from '@playwright/test';

// A Blog Post's body headings take live's Heading 2 weight, 500 (#295; read
// with `node scripts/measure-live/measure.mjs
// /what-can-programmatic-marketing-do-for-your-business/` on 5 Dec 2026).
// Their size follows Tailwind's steps (ADR-0015), so isn't checked.
for (const width of [1440, 390]) {
  test(`a Blog Post's body h2 takes live's weight at ${width}px (#295)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/what-can-programmatic-marketing-do-for-your-business/');
    const h2 = page.locator('[data-blog-body] h2').filter({ hasText: 'Does Programmatic Work?' });
    await expect(h2).toHaveCSS('font-weight', '500');
  });
}
