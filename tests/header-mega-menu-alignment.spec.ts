// From 1024px the mega panel's inner lines up with the header's row, and each
// featured link keeps its label and arrow on one line, as live's (ticket 764,
// part of #66). Structure only: edges compared with each other, never a size
// (ADR-0015 decision 9).
import { test, expect } from '@playwright/test';

for (const width of [1024, 1280, 1440]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } });

    test("the panel's featured links start under the logo, and each label is one line beside its arrow", async ({ page }) => {
      await page.goto('/what-we-do/');
      const nav = page.getByRole('navigation', { name: 'Main' });
      await nav.getByRole('button', { name: 'Insights' }).hover();
      const insights = nav.getByRole('link', { name: 'All our Insights' });
      const industries = nav.getByRole('link', { name: 'View Industries' });
      await expect(industries).toBeVisible();

      const logo = (await page.getByRole('banner').getByRole('link', { name: 'Chesamel home' }).boundingBox())!;
      const first = (await insights.boundingBox())!;
      expect(Math.abs(first.x - logo.x)).toBeLessThanOrEqual(1);

      for (const link of [insights, industries]) {
        const { lines, arrowBeside } = await link.evaluate((a) => {
          const range = document.createRange();
          const text = [...a.childNodes].find((n) => n.nodeType === 3 && n.textContent!.trim())!;
          range.selectNodeContents(text);
          const rects = [...range.getClientRects()].filter((r) => r.width > 0);
          const tops = new Set(rects.map((r) => Math.round(r.top)));
          const t = range.getBoundingClientRect();
          const svg = a.querySelector('svg')!.getBoundingClientRect();
          return { lines: tops.size, arrowBeside: svg.left >= t.right && svg.top < t.bottom && svg.bottom > t.top };
        });
        expect(lines).toBe(1);
        expect(arrowBeside).toBe(true);
      }
    });
  });
}
