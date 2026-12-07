import { expect, test, type Locator } from '@playwright/test';

// On phones an open role's hero meta row puts each icon centred above its
// text, as live's, and stacks the items, but keeps our page margin where
// live's starts at the screen's edge (#341, the Project Manager's answer of
// 4 Dec 2026; live read with `node scripts/measure-live/measure.mjs
// /careers/account-director/` at 390). From 768px it stays one row, each icon
// beside its text.
const metaItem = '[data-component="insight-hero"] [data-meta] > li:has(svg)';

// The box of an item's text, not its icon.
const textBox = (item: Locator) =>
  item.evaluate((el) => {
    const range = document.createRange();
    const node = [...el.childNodes].find((n) => n.textContent?.trim() && n.nodeName !== 'svg')!;
    range.selectNodeContents(node);
    const r = range.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  });

test('an open role’s phone meta row puts each icon above its text, inside the page margin (#341)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/careers/account-director/');
  const items = page.locator(metaItem);
  expect(await items.count()).toBeGreaterThanOrEqual(2);

  const boxes = [];
  for (let i = 0; i < (await items.count()); i++) {
    const item = items.nth(i);
    const icon = await item.locator('svg').boundingBox();
    const box = await item.boundingBox();
    const text = await textBox(item);
    if (!icon || !box) throw new Error('meta item not laid out');
    boxes.push(box);
    // Our page margin (approved deviation), not live's screen edge.
    expect(text.x).toBeGreaterThan(0);
    // The icon centred above its text.
    // (Within 1px: a text range's box and its line box round differently.)
    expect(icon.y + icon.height).toBeLessThanOrEqual(text.y + 1);
    expect(Math.abs(icon.x + icon.width / 2 - (text.x + text.width / 2))).toBeLessThan(1);
  }
  // The items stack, one under the other.
  expect(boxes[1].y).toBeGreaterThanOrEqual(boxes[0].y + boxes[0].height);
});

test('an open role’s meta row keeps each icon beside its text from 768px (#341)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/careers/account-director/');
  const item = page.locator(metaItem).first();
  const icon = await item.locator('svg').boundingBox();
  const text = await textBox(item);
  if (!icon) throw new Error('meta item not laid out');
  // Left of its text, on the same line.
  expect(icon.x + icon.width).toBeLessThanOrEqual(text.x + 1);
  expect(icon.y).toBeLessThan(text.y + text.height);
  expect(icon.y + icon.height).toBeGreaterThan(text.y);
});
