import { test, expect, type Page } from '@playwright/test';

// #484: a Pillar's delivery models band, as live's. Measured on live
// /services/marketing-engine/ at 390, 768, 1024 and 1440px, 6 Dec 2026 (a
// Playwright read of `.card.icon-card`, its h2 and p, and the band's
// `.swiper-button-*`, `.swiper-scrollbar` and `.swiper-pagination`):
// - each tile has a 1px solid rgba(181, 186, 191, 0.6) border, 1px corners
//   and no fill at rest;
// - the heading and its text are 620px wide at most (max-width 620px);
// - the band has no controls: no arrows, track or counter at any width.

test.use({ reducedMotion: 'reduce' });

const band = (page: Page) => page.locator('[data-component="section-delivery-models"]');
const tiles = (page: Page) => page.locator('[data-component="delivery-model-tile"]');

for (const width of [390, 768, 1024, 1440]) {
  test(`at ${width}px the tiles have live's border and no fill, and the band has no controls`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/services/marketing-engine/');
    await tiles(page).first().scrollIntoViewIfNeeded();
    await expect(band(page).locator('[data-slider]')).toHaveAttribute('data-ready', '');
    const styles = await tiles(page).evaluateAll((all) =>
      all.map((e) => {
        const cs = getComputedStyle(e);
        return { border: `${cs.borderTopWidth} ${cs.borderTopStyle} ${cs.borderTopColor}`, radius: cs.borderTopLeftRadius, bg: cs.backgroundColor };
      }),
    );
    expect(styles).toHaveLength(3);
    for (const s of styles) expect(s).toEqual({ border: '1px solid rgba(181, 186, 191, 0.6)', radius: '1px', bg: 'rgba(0, 0, 0, 0)' });
    await expect(band(page).locator('[data-controls], [data-carousel-previous], [data-carousel-next], [data-slide-count]')).toHaveCount(0);
  });
}

for (const width of [768, 1440]) {
  test(`at ${width}px the heading and its text are 620px wide at most`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/services/marketing-engine/');
    const widths = await band(page)
      .locator('hgroup > h2, hgroup > p')
      .evaluateAll((all) => all.map((e) => Math.round(e.getBoundingClientRect().width)));
    expect(widths).toEqual([620, 620]);
  });
}

test('at 390px the arrow keys and keyboard focus still move the slider', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/services/marketing-engine/');
  const first = tiles(page).nth(0);
  const second = tiles(page).nth(1);
  await first.scrollIntoViewIfNeeded();
  await expect(band(page).locator('[data-slider]')).toHaveAttribute('data-ready', '');
  const inView = (i: number) =>
    tiles(page)
      .nth(i)
      .evaluate((e) => {
        const r = e.getBoundingClientRect();
        return r.left >= 0 && r.right <= innerWidth;
      });
  expect(await inView(1)).toBe(false);
  await first.focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => inView(1)).toBe(true);
  await page.keyboard.press('Home');
  await expect.poll(() => inView(0)).toBe(true);
  // Tabbing to an off-screen tile brings it into view.
  await page.keyboard.press('Tab');
  await expect(second).toBeFocused();
  await expect.poll(() => inView(1)).toBe(true);
});
