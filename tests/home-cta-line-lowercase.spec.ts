import { expect, test } from '@playwright/test';

// #858: the homepage's closing call to action reads live's words, which start
// lowercase. `node scripts/measure-live/text.mjs /` printed, 7 Dec 2026:
// "H2: Want to transform your business?" then
// "P: accelerate your business growth into a new age".

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });

test('the homepage call to action line starts lowercase, as live', async ({ page }) => {
  await page.goto('/');
  const band = page.locator('[data-component="cta"]').filter({ hasText: 'Want to transform your business?' });
  await expect(band).toHaveCount(1);
  const line = band.locator('[data-cta-line]');
  await expect(line).toHaveCount(1);
  expect(((await line.textContent()) ?? '').trim()).toBe('/accelerate your business growth into a new age');
});
