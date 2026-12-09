// Contact's London band: the address row as live's (#904, from #873's
// `measure.mjs /contact/`). Below md (768px) the map pin stacks above the
// address, centred, the address text still left-aligned; from md the pin
// sits beside the address.
import { test, expect, type Page } from '@playwright/test';

test.use({ reducedMotion: 'reduce' });

// The row, the pin and the address, read in one frame.
const boxes = (page: Page) =>
  page.locator('[data-office="UK"] [data-office-address]').evaluate((row) => {
    const box = (el: Element) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
    };
    const address = row.querySelector('address')!;
    return {
      row: box(row),
      pin: box(row.querySelector('[data-icon]')!),
      address: box(address),
      align: getComputedStyle(address).textAlign,
    };
  });

test('the address row holds the pin and live\'s address', async ({ page }) => {
  await page.goto('/contact/');
  const row = page.locator('[data-office="UK"] [data-office-address]');
  await expect(row.locator('[data-icon]')).toHaveCount(1);
  await expect(row.locator('address')).toHaveText(/^Office 403, 29 Lincoln’s Inn Fields/);
});

for (const width of [390, 640]) {
  test(`the pin stacks above the address, centred, at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/contact/');
    await page.locator('[data-office="UK"] [data-office-address]').scrollIntoViewIfNeeded();
    const { row, pin, address, align } = await boxes(page);
    expect(pin.bottom).toBeLessThanOrEqual(address.top);
    const middle = (pin.left + pin.right) / 2;
    const rowMiddle = (row.left + row.right) / 2;
    expect(Math.abs(middle - rowMiddle)).toBeLessThan(2);
    expect(['left', 'start']).toContain(align);
  });
}

for (const width of [768, 1440]) {
  test(`the pin sits beside the address at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/contact/');
    await page.locator('[data-office="UK"] [data-office-address]').scrollIntoViewIfNeeded();
    const { pin, address } = await boxes(page);
    expect(pin.right).toBeLessThanOrEqual(address.left);
    expect(pin.top).toBeLessThan(address.bottom);
    expect(pin.bottom).toBeGreaterThan(address.top);
  });
}
