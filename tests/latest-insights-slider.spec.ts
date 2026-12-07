import { test, expect, type Page } from '@playwright/test';

// The homepage's Latest Insights slider controls as live's (#706). At 1440px
// live shows its three posts at once and hides the controls, the counter
// reading "1 / 1" (`text.mjs /` printed `[hidden] DIV: 1 / 1`, 7 Dec 2026).
// Ours read "1 / 2" with the arrows showing once the page had been resized
// under prefers-reduced-motion: the row's transform, cleared before Embla
// measured again, was still in the global rule's 0.01ms transition.

const controls = (page: Page) => page.getByRole('region', { name: 'Latest Insights' }).locator('[data-controls]');

for (const reducedMotion of ['reduce', 'no-preference'] as const) {
  test.describe(`motion ${reducedMotion}`, () => {
    test.use({ reducedMotion });

    test('at 1440px the controls stay hidden, before and after a resize', async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto('/');
      const row = controls(page);
      await expect(page.getByRole('region', { name: 'Latest Insights' }).locator('[data-slider][data-ready]')).toHaveCount(1);
      await expect(row).toBeHidden();
      await expect(row.locator('[data-slide-count]')).toHaveText('1 / 1');
      // A narrower window resizes the slider's row, so Embla measures again.
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.waitForTimeout(500);
      await page.setViewportSize({ width: 1440, height: 900 });
      await expect(row).toBeHidden();
      await expect(row.locator('[data-slide-count]')).toHaveText('1 / 1');
    });

    test('from 390px back to 1440px the controls hide again', async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto('/');
      await expect(controls(page)).toBeVisible();
      await page.setViewportSize({ width: 1440, height: 900 });
      await expect(controls(page)).toBeHidden();
      await expect(controls(page).locator('[data-slide-count]')).toHaveText('1 / 1');
    });
  });
}

test('at 390px the arrows show and the counter is hidden, as live', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const row = controls(page);
  await expect(row).toBeVisible();
  await expect(row.getByRole('button', { name: 'Previous' })).toBeVisible();
  await expect(row.getByRole('button', { name: 'Next' })).toBeVisible();
  await expect(row.locator('[data-slide-count]')).toBeHidden();
});
