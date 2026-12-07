// Contact's Office cards show no phone row, as live's Qatar, KSA, US and
// Nordics cards show none (ticket 566, the Project Manager's answer of 6 Dec
// 2026: "Remove, as live."). The phone numbers stay in the data, for the
// structured data, and on the contact details beside the form.
import { test, expect } from '@playwright/test';

test('no Office card on Contact shows a phone or a tap-to-call link', async ({ page }) => {
  await page.goto('/contact/');
  const cards = page.locator('[data-component="office-card"]');
  await expect(cards).toHaveCount(4);
  await expect(cards.locator('a[href^="tel:"]')).toHaveCount(0);
  await expect(cards.locator('[data-icon="smartphone"]')).toHaveCount(0);
  for (const phone of ['+974 40078422', '+966 011 2432 694']) {
    await expect(cards.getByText(phone)).toHaveCount(0);
  }
});

test('the style guide Office cards show no phone either', async ({ page }) => {
  await page.goto('/style-guide/');
  const cards = page.locator('[data-component="office-card"]');
  await expect(cards.first()).toBeAttached();
  await expect(cards.locator('a[href^="tel:"]')).toHaveCount(0);
});
