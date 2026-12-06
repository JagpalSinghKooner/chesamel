import { expect, test } from '@playwright/test';

// The breadcrumb strip on phones (#400), as live's: below lg its row keeps
// 40px free at the right, a long trail wraps there inside a strip still 68px
// tall, and a 40 by 40 chevron button shows only when the trail wraps
// (`measure.mjs /careers/account-director/` at 390: row 311 wide, widths
// 50,8,64,8,143,40, the last step at x 20 y 64; /industries/finance/ one
// line, no button). Live's button does nothing; ours opens the strip to the
// row's height and closes it again (R2, the Project Manager's answer on #399).
// Reduced motion keeps the scroll reveal still, so boxes aren't read mid-fade.
// The steps, not the slashes between them (centred, so they start lower).
const steps = 'ol > li:not([data-slot="breadcrumb-separator"])';

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
});

test('at 390px a long trail wraps, is clipped at 68px, and the button opens and closes the strip', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/careers/account-director/');
  const strip = page.locator('[data-breadcrumb-strip]');
  const list = strip.locator('ol');
  const button = strip.locator('[data-breadcrumb-toggle]');

  const boxes = await list.evaluate((ol) => {
    const box = (e: Element) => e.getBoundingClientRect();
    const items = [...ol.children].map((li) => ({ left: box(li).left, top: box(li).top, width: box(li).width }));
    const pad = parseFloat(getComputedStyle(ol).paddingRight);
    return { items, contentWidth: box(ol).width - pad, pad, row: box(ol) };
  });
  // The row keeps 40px free: 350px of content less 40px.
  expect(boxes.pad).toBe(40);
  expect(Math.round(boxes.contentWidth)).toBe(310);
  // "Account Director" wraps to the row's start, 44px under the first line.
  const first = boxes.items[0];
  const lastStep = boxes.items[boxes.items.length - 1];
  expect(Math.round(lastStep.left)).toBe(Math.round(first.left));
  expect(Math.round(lastStep.top - first.top)).toBe(44);

  // Closed: 68px, the wrapped step clipped, the button 40 by 40 in the free 40px.
  await expect(button).toBeVisible();
  await expect(button).toHaveAttribute('aria-expanded', 'false');
  await expect(button).toHaveAttribute('aria-controls', 'breadcrumb-trail');
  expect(Math.round(await strip.evaluate((e) => e.getBoundingClientRect().height))).toBe(68);
  const b = await button.evaluate((e) => e.getBoundingClientRect().toJSON());
  expect(Math.round(b.width)).toBe(40);
  expect(Math.round(b.height)).toBe(40);
  expect(Math.round(b.right)).toBe(Math.round(boxes.row.right));
  expect(Math.round(b.top - boxes.row.top)).toBe(14);
  await expect(button.locator('svg[data-icon="breadcrumb-chevron"]')).toHaveCSS('opacity', '0.5');
  await expect(button.locator('svg[data-icon="breadcrumb-chevron"]')).toHaveCSS('color', 'rgb(127, 132, 140)');

  // Open: the strip grows to the row's height (20 + 28 + 16 + 28 + 20).
  await button.click();
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  await expect.poll(() => strip.evaluate((e) => Math.round(e.getBoundingClientRect().height))).toBe(112);
  await expect(strip.locator('[aria-current="page"]')).toBeInViewport();

  // Closed again from the keyboard.
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(button).toHaveAttribute('aria-expanded', 'false');
  await expect.poll(() => strip.evaluate((e) => Math.round(e.getBoundingClientRect().height))).toBe(68);
});

test('at 390px a short trail stays on one line with no button, the 40px still kept free', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/industries/finance/');
  const strip = page.locator('[data-breadcrumb-strip]');
  await expect(strip.locator('[data-breadcrumb-toggle]')).toBeHidden();
  await expect(strip.locator('ol')).toHaveCSS('padding-right', '40px');
  const tops = await strip.locator(steps).evaluateAll((lis) => lis.map((li) => Math.round(li.getBoundingClientRect().top)));
  expect(new Set(tops).size).toBe(1);
});

test('at 1440px the trail is one line across the full width, with no button and nothing kept free', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/careers/account-director/');
  const strip = page.locator('[data-breadcrumb-strip]');
  await expect(strip.locator('[data-breadcrumb-toggle]')).toBeHidden();
  await expect(strip.locator('ol')).toHaveCSS('padding-right', '0px');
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
