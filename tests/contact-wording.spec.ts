// Contact's wording as live's (#1073, `text.mjs /contact/`): the breadcrumb
// ends on "Contact Us", and the London band's address reads "Holborn London"
// with no comma. The hero's heading stays "Get in touch", as live's.
import { test, expect } from '@playwright/test';

test('Contact\'s breadcrumb ends on "Contact Us" and its hero still reads "Get in touch"', async ({ page }) => {
  await page.goto('/contact/');
  const trail = page.locator('[data-breadcrumb-strip]');
  await expect(trail.getByRole('link', { name: 'Home' })).toBeVisible();
  await expect(trail.locator('[data-slot="breadcrumb-page"]')).toHaveText('Contact Us');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Get in touch');
});

test('the London band\'s address reads "Holborn London" with no comma, as live\'s', async ({ page }) => {
  await page.goto('/contact/');
  await expect(page.locator('[data-office="UK"] address')).toHaveText('Office 403, 29 Lincoln’s Inn Fields, Holborn London, WC2A 3EG, UK');
});
