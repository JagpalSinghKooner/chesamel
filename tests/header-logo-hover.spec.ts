import { test, expect } from '@playwright/test';

// The header logo turns black when the header turns white (#291, #290's
// Brief). Live has one white logo whose filter goes to brightness(0) over the
// header's `all 0.3s ease` (`motion.mjs /`: the navigation section's elements
// `transition all 0.3s ease delay 0s`).
test.use({ viewport: { width: 1440, height: 900 } });

const logo = '[data-header] [data-header-logo]';

test('home: the white logo turns black over 0.3s ease while the header is hovered', async ({ page }) => {
  await page.goto('/');
  await page.mouse.move(700, 600);
  const mark = page.locator(logo);
  await expect(mark).toHaveCount(1);
  await expect(mark.locator('[data-logo-tone]')).toHaveAttribute('data-logo-tone', 'on-dark');
  await expect(mark).toHaveCSS('filter', 'none');
  await expect(mark).toHaveCSS('transition-duration', '0.3s');
  await expect(mark).toHaveCSS('transition-timing-function', 'ease');
  await expect(mark).toHaveCSS('transition-property', 'all');

  await page.locator('[data-header]').hover({ position: { x: 700, y: 50 } });
  await expect(page.locator('[data-header]')).toHaveAttribute('data-tone', 'light');
  await expect(mark).toHaveCSS('filter', 'brightness(0)');

  await page.mouse.move(700, 600);
  await expect(mark).toHaveCSS('filter', 'none');
});

test('home: keyboard focus in the header turns the logo black too (R2)', async ({ page }) => {
  await page.goto('/');
  await page.mouse.move(700, 600);
  await page.locator('[data-header]').getByRole('link', { name: 'Chesamel home' }).focus();
  await expect(page.locator(logo)).toHaveCSS('filter', 'brightness(0)');
});

test('dark look: one white logo, which fades to black when the header turns light', async ({ page }) => {
  await page.goto('/what-we-do/');
  await page.mouse.move(700, 600);
  const mark = page.locator(logo);
  await expect(mark).toHaveCount(1);
  await expect(mark).toHaveCSS('filter', 'none');
  await page.locator('[data-header]').evaluate((h) => h.setAttribute('data-tone', 'light'));
  await expect(mark).toHaveCSS('filter', 'brightness(0)');
});

test('white look keeps its dark logo with no filter', async ({ page }) => {
  await page.goto('/contact/');
  await expect(page.locator(logo)).toHaveCount(0);
  const tone = page.locator('[data-header] a[aria-label="Chesamel home"] [data-logo-tone]');
  await expect(tone).toHaveCount(1);
  await expect(tone).toHaveAttribute('data-logo-tone', 'on-light');
});
