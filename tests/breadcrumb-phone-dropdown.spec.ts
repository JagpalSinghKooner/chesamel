import { expect, test } from '@playwright/test';

// The breadcrumb strip on phones (#400), as live's: below lg a long trail
// wraps inside a strip that clips it, and a chevron button at the row's right
// shows only when the trail wraps (`measure.mjs /careers/account-director/`
// at 390; /industries/finance/ one line, no button). Live's button does
// nothing; ours opens the strip to the row's height and closes it again (R2,
// the Project Manager's answer on #399). Reduced motion keeps the scroll
// reveal still, so boxes aren't read mid-fade.
// The steps, not the slashes between them (centred, so they start lower).
const steps = 'ol > li:not([data-slot="breadcrumb-separator"])';

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
});

test('at 390px a long trail wraps, is clipped, and the button opens and closes the strip', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/careers/account-director/');
  const strip = page.locator('[data-breadcrumb-strip]');
  const list = strip.locator('ol');
  const button = strip.locator('[data-breadcrumb-toggle]');
  const stripHeight = () => strip.evaluate((e) => Math.round(e.getBoundingClientRect().height));

  const boxes = await list.evaluate((ol) => {
    const box = (e: Element) => e.getBoundingClientRect();
    const items = [...ol.children].map((li) => ({ left: box(li).left, top: box(li).top }));
    return { items, row: box(ol) };
  });
  // "Account Director" wraps to the row's start, under the first line.
  const first = boxes.items[0];
  const lastStep = boxes.items[boxes.items.length - 1];
  expect(Math.abs(lastStep.left - first.left)).toBeLessThanOrEqual(1);
  expect(lastStep.top).toBeGreaterThan(first.top);

  // Closed: the wrapped step clipped, the button at the row's right.
  await expect(button).toBeVisible();
  await expect(button).toHaveAttribute('aria-expanded', 'false');
  await expect(button).toHaveAttribute('aria-controls', 'breadcrumb-trail');
  const closed = await stripHeight();
  const b = await button.evaluate((e) => e.getBoundingClientRect().toJSON());
  expect(Math.abs(b.right - boxes.row.right)).toBeLessThanOrEqual(1);
  await expect(button.locator('svg[data-icon="breadcrumb-chevron"]')).toHaveCSS('opacity', '0.5');
  await expect(button.locator('svg[data-icon="breadcrumb-chevron"]')).toHaveCSS('color', 'rgb(127, 132, 140)');

  // Open: the strip grows to the row's height.
  await button.click();
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  await expect.poll(stripHeight).toBeGreaterThan(closed);
  await expect(strip.locator('[aria-current="page"]')).toBeInViewport();

  // Closed again from the keyboard.
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(button).toHaveAttribute('aria-expanded', 'false');
  await expect.poll(stripHeight).toBe(closed);
});

test('at 390px a short trail stays on one line with no button', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/industries/finance/');
  const strip = page.locator('[data-breadcrumb-strip]');
  await expect(strip.locator('[data-breadcrumb-toggle]')).toBeHidden();
  const tops = await strip.locator(steps).evaluateAll((lis) => lis.map((li) => Math.round(li.getBoundingClientRect().top)));
  expect(new Set(tops).size).toBe(1);
});

test('at 1440px the trail is one line, with no button', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/careers/account-director/');
  const strip = page.locator('[data-breadcrumb-strip]');
  await expect(strip.locator('[data-breadcrumb-toggle]')).toBeHidden();
  const tops = await strip.locator(steps).evaluateAll((lis) => lis.map((li) => Math.round(li.getBoundingClientRect().top)));
  expect(new Set(tops).size).toBe(1);
});

test('widening an open strip past lg closes it and hides the button', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/careers/account-director/');
  const strip = page.locator('[data-breadcrumb-strip]');
  const button = strip.locator('[data-breadcrumb-toggle]');
  await button.click();
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(button).toBeHidden();
  await expect(button).toHaveAttribute('aria-expanded', 'false');
  expect(await strip.evaluate((e) => e.style.maxHeight)).toBe('');
});

test('the button turns Indigo on hover, with a 30% Indigo layer', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/careers/account-director/');
  const button = page.locator('[data-breadcrumb-toggle]');
  await button.hover();
  const chevron = button.locator('svg[data-icon="breadcrumb-chevron"]');
  await expect(chevron).toHaveCSS('opacity', '1');
  await expect(chevron).toHaveCSS('color', 'rgb(115, 66, 255)');
  const layer = button.locator('span').first();
  await expect(layer).toHaveCSS('opacity', '0.3');
  await expect(layer).toHaveCSS('background-color', 'rgb(115, 66, 255)');
});
