// Contact hero's icons as live's (#1138, from `colours.mjs /contact/` and a
// hover probe, 9 Dec 2026): the email's envelope and the phone are drawn in
// Indigo (live's stroke 115,66,255), and each social tile is Indigo at 5%
// (live's `li` fill 115,66,255@0.05, the `social-tile` role) with no border
// and an Indigo logo, turning solid Indigo with a light logo hovered, as live's.
import { test, expect, type Locator } from '@playwright/test';

test.use({ reducedMotion: 'reduce' });

// The colour a class gives, read from a probe beside the element.
const probe = (el: Locator, cls: string, prop: 'color' | 'backgroundColor') =>
  el.evaluate(
    (node, [c, p]) => {
      const s = document.createElement('span');
      s.className = c;
      node.parentElement!.append(s);
      const v = getComputedStyle(s)[p as 'color'];
      s.remove();
      return v;
    },
    [cls, prop],
  );

test('the email and phone icons are Indigo', async ({ page }) => {
  await page.goto('/contact/');
  const icons = page.locator('[data-component="contact-details"] [data-contact-detail] [data-icon]');
  await expect(icons).toHaveCount(2);
  const indigo = await probe(icons.first(), 'text-emphasis', 'color');
  for (const icon of await icons.all()) {
    expect(await icon.evaluate((el) => getComputedStyle(el).color)).toBe(indigo);
  }
});

test('each social tile is an Indigo tint with no border and an Indigo logo', async ({ page }) => {
  await page.goto('/contact/');
  const tiles = page.locator('[data-component="contact-details"] ul a');
  await expect(tiles).toHaveCount(3);
  const tint = await probe(tiles.first(), 'bg-social-tile', 'backgroundColor');
  const indigo = await probe(tiles.first(), 'text-emphasis', 'color');
  // Live's tint is Indigo at 5%: the same colour as the logo, at alpha 0.05.
  expect(tint).toMatch(/[,/] ?0\.05\)$/);
  for (const tile of await tiles.all()) {
    const s = await tile.evaluate((el) => {
      const cs = getComputedStyle(el);
      // Tailwind's base styles make every border solid, so no border is a 0 width.
      return { bg: cs.backgroundColor, border: cs.borderTopWidth, color: cs.color };
    });
    expect(s).toEqual({ bg: tint, border: '0px', color: indigo });
  }
});

test('a social tile hovered is solid Indigo with a light logo', async ({ page }) => {
  await page.goto('/contact/');
  const tile = page.locator('[data-component="contact-details"] ul a').first();
  const primary = await probe(tile, 'bg-primary', 'backgroundColor');
  const inverse = await probe(tile, 'text-inverse', 'color');
  await tile.hover();
  await expect.poll(() => tile.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(primary);
  await expect.poll(() => tile.evaluate((el) => getComputedStyle(el).color)).toBe(inverse);
});
