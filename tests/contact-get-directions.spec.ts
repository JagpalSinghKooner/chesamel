// Contact's London band: "Get Directions" as live's (#873's Brief, #874). A
// bordered box with the label and Google's five-colour Maps pin, no ↗ arrow;
// the pin beside the label from md (768px), under it below. Ours stays a link
// to Google Maps (approved, #43).
import { test, expect, type Page } from '@playwright/test';

test.use({ reducedMotion: 'reduce' });

const directions = (page: Page) => page.locator('[data-office="UK"]').getByRole('link', { name: 'Get Directions' });

// The label's text box and the pin's box, read in one frame.
const boxes = (page: Page) =>
  page.locator('[data-office="UK"] [data-directions]').evaluate((link) => {
    const range = document.createRange();
    const text = [...link.childNodes].find((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim());
    if (!text) throw new Error('No label text');
    range.selectNodeContents(text);
    const label = range.getBoundingClientRect();
    const pin = link.querySelector('[data-directions-pin]')!.getBoundingClientRect();
    return { label: { left: label.left, right: label.right, top: label.top, bottom: label.bottom }, pin: { left: pin.left, right: pin.right, top: pin.top, bottom: pin.bottom } };
  });

test('Get Directions links Google Maps with the Maps pin and no arrow', async ({ page }) => {
  await page.goto('/contact/');
  const link = directions(page);
  await expect(link).toHaveText('Get Directions');
  await expect(link).toHaveAttribute('href', /^https:\/\/www\.google\.com\/maps\/search\//);
  await expect(link.locator('[data-icon]')).toHaveCount(0);
  await expect(link).not.toContainText('↗');
  const pin = link.locator('img[data-directions-pin]');
  await expect(pin).toHaveAttribute('src', '/images/google-maps-pin.svg');
  await expect(pin).toHaveAttribute('alt', '');
});

test('the pin sits beside the label at 1440', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/contact/');
  await directions(page).scrollIntoViewIfNeeded();
  const { label, pin } = await boxes(page);
  expect(pin.left).toBeGreaterThanOrEqual(label.right);
  expect(pin.top).toBeLessThan(label.bottom);
  expect(pin.bottom).toBeGreaterThan(label.top);
});

test('the pin sits under the label, both centred, at 390', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/contact/');
  await directions(page).scrollIntoViewIfNeeded();
  const { label, pin } = await boxes(page);
  expect(pin.top).toBeGreaterThanOrEqual(label.bottom);
  // Centred: the pin's middle lies within the label's span.
  const middle = (pin.left + pin.right) / 2;
  expect(middle).toBeGreaterThan(label.left);
  expect(middle).toBeLessThan(label.right);
});
