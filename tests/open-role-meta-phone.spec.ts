import { expect, test } from '@playwright/test';

// On phones an open role's hero meta row puts each icon centred 8px above its
// text, as live's, but keeps our 20px page margin where live's starts at the
// screen's edge (#341, the Project Manager's answer of 4 Dec 2026). Live's
// values, from `node scripts/measure-live/measure.mjs /careers/account-director/`
// at 390 on 4 Dec 2026: pin 20x20 at x 28, y 322, "London, UK" at x 0, y 350;
// calendar at x 37; 12px between the items. From 768px it stays one row,
// each icon beside its text.
const metaItem = '[data-component="insight-hero"] [data-meta] > li:has(svg)';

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
    const text = await item.evaluate((el) => {
      const range = document.createRange();
      const node = [...el.childNodes].find((n) => n.textContent?.trim() && n.nodeName !== 'svg')!;
      range.selectNodeContents(node);
      const r = range.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width };
    });
    if (!icon || !box) throw new Error('meta item not laid out');
    boxes.push(box);
    // Our 20px page margin (approved deviation), not live's 0.
    expect(Math.round(text.x)).toBe(20);
    // The icon centred above its text, 8px clear of it.
    // (Within 1px: a text range's box and its line box round differently.)
    expect(Math.abs(icon.y + icon.height + 8 - text.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(icon.x + icon.width / 2 - (text.x + text.width / 2))).toBeLessThan(1);
  }
  // 12px between items, as live's.
  expect(Math.round(boxes[1].y - (boxes[0].y + boxes[0].height))).toBe(12);
});

test('an open role’s meta row keeps each icon beside its text from 768px (#341)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/careers/account-director/');
  const item = page.locator(metaItem).first();
  const icon = await item.locator('svg').boundingBox();
  const box = await item.boundingBox();
  if (!icon || !box) throw new Error('meta item not laid out');
  expect(icon.height).toBe(20);
  expect(box.height).toBeLessThan(30);
});
