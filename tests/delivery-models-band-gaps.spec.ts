import { test, expect } from '@playwright/test';

// #555: a Pillar's delivery models band spaces its tiles as live's. Measured
// on live /services/marketing-engine/, 7 Dec 2026, with a Playwright read of
// the band's text (`p.wp-block-paragraph`), its slider
// (`section.default-color-slider`, its `margin-top`) and the band's own
// `margin-bottom` (the band ends with the tiles):
// - the tiles sit 32px under the text to 768px, growing evenly to 66px at
//   1248px;
// - the band leaves 46px under the tiles to 768px, growing evenly to 105px at
//   1248px, before the next band.
const live = [
  { width: 390, gap: 32, end: 46 },
  { width: 768, gap: 32, end: 46 },
  { width: 900, gap: 41.35, end: 62.21 },
  { width: 1024, gap: 50.13, end: 77.45 },
  { width: 1200, gap: 62.6, end: 99.08 },
  { width: 1440, gap: 66, end: 105 },
];

test.use({ reducedMotion: 'reduce' });

for (const { width, gap, end } of live) {
  test(`at ${width}px the tiles sit live's ${gap}px under the text and the band ends ${end}px under them`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/services/marketing-engine/');
    const band = page.locator('[data-component="section-delivery-models"]');
    await band.locator('[data-component="delivery-model-tile"]').first().scrollIntoViewIfNeeded();
    // No wait for the Slider's `data-ready`: these gaps are CSS alone, and that
    // flag sometimes never came in repeat runs (1 in 30 at 900px).
    // One evaluate, so every box comes from the same frame.
    const got = await band.evaluate((section) => {
      const text = section.querySelector('hgroup > p')!.getBoundingClientRect();
      const tile = section.querySelector('[data-component="delivery-model-tile"]')!.getBoundingClientRect();
      const box = section.getBoundingClientRect();
      return { gap: tile.top - text.bottom, end: box.bottom - tile.bottom };
    });
    expect(Math.abs(got.gap - gap), `gap ${got.gap}`).toBeLessThanOrEqual(1);
    expect(Math.abs(got.end - end), `end ${got.end}`).toBeLessThanOrEqual(1);
  });
}
