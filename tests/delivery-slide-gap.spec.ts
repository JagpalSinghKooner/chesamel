import { test, expect } from '@playwright/test';

// #478: live's delivery model slides on a Pillar page sit 20px apart at every
// width (measure.mjs --widths=390,700,1000,1440 /services/marketing-engine/,
// 6 Dec 2026: steps of 371, 325, 307 and 433px for slides 351, 305, 287 and
// 413px wide). Ours did 24px, the Slider's default.

test.use({ reducedMotion: 'reduce' });

for (const width of [390, 700, 1024, 1440]) {
  test(`at ${width}px the delivery slides sit 20px apart`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/services/marketing-engine/');
    const first = page.locator('[data-component="delivery-model-tile"]').first();
    await first.scrollIntoViewIfNeeded();
    // Both boxes in one read, so they come from the same frame.
    const gap = await page.locator('[data-component="section-delivery-models"] [data-slide]').evaluateAll((slides) => {
      const [a, b] = slides.slice(0, 2).map((s) => s.firstElementChild!.getBoundingClientRect());
      return b.left - a.right;
    });
    expect(Math.round(gap)).toBe(20);
  });
}
