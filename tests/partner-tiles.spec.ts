import { test, expect } from '@playwright/test';

// #67: Our Network's partners as live: the heading on its own Black band,
// Logo Tiles four to a page on phones and nine from 768px (Tailwind's md,
// where live changes), and live's arrows Pager.

const page1 = '/who-we-are/network/';

for (const [width, perPage, pages] of [
  [390, 4, 3],
  [767, 4, 3],
  [768, 9, 2],
  [1440, 9, 2],
] as const) {
  test(`at ${width}px the partners show ${perPage} tiles a page over ${pages} pages`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(page1);
    const partners = page.locator('[data-paged-cards]');
    const tiles = partners.locator('[data-card]');
    await expect(tiles.filter({ visible: true })).toHaveCount(perPage);
    const pager = partners.getByRole('navigation', { name: 'Our Partner Brands pages' });
    await expect(pager.getByRole('button', { name: /^Page \d$/ }).filter({ visible: true })).toHaveCount(pages);
    // Previous and next always show, disabled at the ends.
    await expect(pager.getByRole('button', { name: 'Previous page' })).toBeDisabled();
    await expect(pager.getByRole('button', { name: 'Next page' })).toBeEnabled();
    await expect(pager.getByRole('button', { name: 'First page' })).toHaveCount(0);
    await pager.getByRole('button', { name: `Page ${pages}` }).click();
    await expect(pager.getByRole('button', { name: 'Next page' })).toBeDisabled();
    await expect(pager.getByRole('button', { name: 'Previous page' })).toBeEnabled();
    await expect(tiles.filter({ visible: true })).toHaveCount(10 - perPage * (pages - 1));
  });
}

test('crossing 768px pages the partners again from page 1', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(page1);
  const tiles = page.locator('[data-paged-cards] [data-card]');
  await page.getByRole('navigation', { name: 'Our Partner Brands pages' }).getByRole('button', { name: 'Page 2' }).click();
  await expect(tiles.filter({ visible: true })).toHaveCount(1);
  await page.setViewportSize({ width: 390, height: 900 });
  await expect(tiles.filter({ visible: true })).toHaveCount(4);
  await expect(tiles.first()).toBeVisible();
});

test('the partners heading sits on a Black band above the tiles', async ({ page }) => {
  await page.goto(page1);
  const heading = page.getByRole('heading', { level: 2, name: 'Our Partner Brands' });
  const band = heading.locator('xpath=ancestor::div[contains(@class, "bg-band-dark")]');
  await expect(band).toHaveCount(1);
  await expect(band).toHaveCSS('background-color', 'rgb(20, 31, 38)');
  const bandBottom = await band.evaluate((b) => b.getBoundingClientRect().bottom);
  const firstTileTop = await page.locator('[data-paged-cards] [data-card]').first().evaluate((t) => t.getBoundingClientRect().top);
  expect(firstTileTop).toBeGreaterThan(bandBottom);
});

test('a Logo Tile shows its logo at rest, and its name and line on focus as on hover', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(page1);
  const tile = page.locator('[data-component="logo-tile"]').first();
  await expect(tile.locator('img')).toHaveAttribute('src', '/images/partners/google-cloud.svg');
  const panel = tile.locator('[data-logo-tile-panel]');
  await expect(panel).toHaveCSS('opacity', '0');
  await tile.hover();
  await expect(panel).toHaveCSS('opacity', '1');
  await page.mouse.move(0, 0);
  await expect(panel).toHaveCSS('opacity', '0');
  await tile.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(tile).toBeFocused();
  await expect(panel).toHaveCSS('opacity', '1');
  await expect(panel.getByRole('heading', { level: 3, name: 'Google Cloud' })).toBeVisible();
});
