import { test, expect } from '@playwright/test';

// #296: live's delivery model slider shows two tiles at a time below 768px
// once the window is 500px wide (measure.mjs --widths=490,500,600,767 on
// /services/marketing-engine/, 5 Dec 2026). Ours does from 640px (sm),
// Tailwind's breakpoint (register row on breakpoints, #43); one below that,
// three from 1024px.

const inView = async (page: import('@playwright/test').Page, width: number) => {
  await page.setViewportSize({ width, height: 900 });
  await page.goto('/services/marketing-engine/');
  const first = page.locator('[data-component="delivery-model-tile"]').first();
  await first.scrollIntoViewIfNeeded();
  // Every tile's box in one read, so they come from the same frame.
  return page.locator('[data-component="delivery-model-tile"]').evaluateAll((tiles, w) => {
    const boxes = tiles.map((t) => t.getBoundingClientRect());
    return boxes.filter((b) => b.left >= 0 && b.right <= w + 1).length;
  }, width);
};

test.use({ reducedMotion: 'reduce' });

for (const [width, count] of [
  [390, 1],
  [639, 1],
  [640, 2],
  [700, 2],
  [767, 2],
  [768, 2],
  [1024, 3],
] as const) {
  test(`at ${width}px the delivery slider shows ${count} tile${count > 1 ? 's' : ''} at a time`, async ({ page }) => {
    expect(await inView(page, width)).toBe(count);
  });
}
