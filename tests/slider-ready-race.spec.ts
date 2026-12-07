// #579: Fulldev's Carousel sends `carousel:init` once, inside an animation
// frame, and the Slider set `data-ready` and its counter only on that event.
// On a slow runner the frame could fire before the Slider's script ran, so the
// event was missed for good and tests waiting for `data-ready` failed now and
// then. These tests force that order every time: the Carousel's frame runs at
// once, so its event goes out before the Slider's script runs, and the Slider
// must still start from the Carousel's API.
import { expect, test, type Page } from '@playwright/test';

async function carouselInitFirst(page: Page) {
  await page.addInitScript(() => {
    const original = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback: FrameRequestCallback) => {
      // Only the Carousel's own start, matched by its event's name.
      if (String(callback).includes('carousel:init')) {
        callback(performance.now());
        return 0;
      }
      return original(callback);
    };
  });
}

const pages = ['/who-we-are/', '/services/marketing-engine/', '/industries/finance/'];

for (const path of pages) {
  test(`${path}: every Slider is ready when the Carousel starts first`, async ({ page }) => {
    await carouselInitFirst(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(path);
    const sliders = page.locator('[data-slider]');
    const count = await sliders.count();
    expect(count).toBeGreaterThan(0);
    for (let i = 0; i < count; i++) await expect(sliders.nth(i)).toHaveAttribute('data-ready', '');
  });
}

test('Our Approach: the counter reads "1 / 4" when the Carousel starts first', async ({ page }) => {
  await carouselInitFirst(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/who-we-are/');
  const slider = page.locator('[data-component="section-cards"]', { hasText: 'Our Approach' }).locator('[data-slider]');
  await expect(slider).toHaveAttribute('data-ready', '');
  await expect(slider.locator('[data-controls]')).toBeVisible();
  await expect(slider.locator('[data-slide-count]')).toHaveText('1 / 4');
});
