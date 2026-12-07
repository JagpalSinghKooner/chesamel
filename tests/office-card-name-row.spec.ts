import { test, expect, type Page } from '@playwright/test';

// Ticket 728: Contact's Office card name row and the "Our Other Locations"
// heading, as live's. Structure only (ADR-0015 decision 9): what sits beside
// or above what, and what is centred or right-aligned, never a size.
//   - From 768px the name sits beside the arrow box, centred against it, and
//     the map pin beside the address.
//   - Below 768px the arrow box sits under the name, both centred in the card,
//     and the pin sits over the address.
//   - The heading and its eyebrow are right-aligned at every width.

test.use({ reducedMotion: 'reduce' });

async function boxes(page: Page) {
  const card = page.locator('[data-component="office-card"]').first();
  await card.scrollIntoViewIfNeeded();
  return card.evaluate((el) => {
    const r = (node: Element | null) => {
      const b = node!.getBoundingClientRect();
      return { left: b.left, right: b.right, top: b.top, bottom: b.bottom, cx: b.left + b.width / 2, cy: b.top + b.height / 2 };
    };
    const row = el.querySelector('[data-office-name-row]')!;
    const address = el.querySelector('[data-office-address-row]')!;
    return {
      card: r(el),
      name: r(row.querySelector('h3 a, h3')),
      arrow: r(row.lastElementChild),
      pin: r(address.querySelector('svg')),
      address: r(address.querySelector('address')),
    };
  });
}

for (const width of [1440, 768]) {
  test(`Office card name sits beside the arrow box, centred against it, at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/contact/');
    const b = await boxes(page);
    expect(b.arrow.left).toBeGreaterThanOrEqual(b.name.right);
    expect(Math.abs(b.arrow.cy - b.name.cy)).toBeLessThanOrEqual(1);
    expect(b.address.left).toBeGreaterThanOrEqual(b.pin.right);
  });
}

for (const width of [390, 640]) {
  test(`Office card name and arrow box stack, centred, with the pin over the address at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/contact/');
    const b = await boxes(page);
    expect(b.arrow.top).toBeGreaterThanOrEqual(b.name.bottom);
    expect(Math.abs(b.name.cx - b.card.cx)).toBeLessThanOrEqual(1);
    expect(Math.abs(b.arrow.cx - b.card.cx)).toBeLessThanOrEqual(1);
    expect(b.address.top).toBeGreaterThanOrEqual(b.pin.bottom);
  });
}

for (const width of [1440, 390]) {
  test(`"Our Other Locations" and its eyebrow are right-aligned at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/contact/');
    const hgroup = page.locator('hgroup', { has: page.getByRole('heading', { name: 'Our Other Locations' }) });
    await expect(hgroup).toHaveCSS('text-align', 'end');
  });
}
