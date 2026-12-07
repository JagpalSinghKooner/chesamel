import { test, expect, type Page } from '@playwright/test';

// Ticket 289: hovering a Team Member photo, as live's Our Team page. Over
// 300ms ease the frame turns Indigo at 60%, the brand rings fade in behind
// the photo (turning for ever, 8s linear) and the icon glyphs turn white.
// Live's icon boxes turn white at 20%; ours turn an opaque mid Indigo, so the
// white glyph passes 3:1 over a dark photo (ticket 519, R2). An icon box
// hovered itself keeps its own hover.

const frame = (page: Page) => page.locator('[data-component="team-card"] [data-team-photo]').filter({ visible: true }).first();

test.describe('Team Member photo hover', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/who-we-are/our-team/');
    await frame(page).scrollIntoViewIfNeeded();
  });

  test('turns the frame Indigo, fades the rings in and lightens the icon boxes', async ({ page }) => {
    const photo = frame(page);
    const rings = photo.locator('[data-component="brandmark-rings"]');
    const box = photo.locator('a').first();

    await expect(photo).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(rings).toHaveCSS('opacity', '0');
    await expect(box).toHaveCSS('background-color', 'rgb(219, 209, 247)');
    await expect(box).toHaveCSS('color', 'rgb(115, 66, 255)');
    for (const element of [photo, rings, box]) {
      await expect(element).toHaveCSS('transition-duration', '0.3s');
      await expect(element).toHaveCSS('transition-timing-function', 'ease');
    }

    await photo.hover({ position: { x: 150, y: 60 } });
    await expect(photo).toHaveCSS('background-color', 'rgba(115, 66, 255, 0.6)');
    await expect(rings).toHaveCSS('opacity', '1');
    await expect(box).toHaveCSS('background-color', 'rgb(155, 123, 250)');
    await expect(box).toHaveCSS('color', 'rgb(255, 255, 255)');
    await expect(rings).toHaveCSS('color', 'rgb(115, 66, 255)');

    // The rings sit behind the photo, cut off by the frame, as live's.
    await expect(photo).toHaveCSS('overflow', 'hidden');
    const z = await photo.evaluate((el) => {
      const svg = el.querySelector('svg')!;
      const img = el.querySelector('img')!;
      return svg.compareDocumentPosition(img) & Node.DOCUMENT_POSITION_FOLLOWING;
    });
    expect(z).toBeTruthy();

    // An icon box hovered itself keeps its own hover colour.
    await box.hover();
    await expect(box).toHaveCSS('background-color', 'rgb(115, 66, 255)');
  });

  test('the rings turn for ever, 8 seconds a turn, linear', async ({ page }) => {
    const timings = await frame(page)
      .locator('[data-component="brandmark-rings"] path')
      .first()
      .evaluate((path) => path.getAnimations().map((a) => a.effect!.getComputedTiming()));
    expect(timings.length).toBe(1);
    expect(timings[0].iterations).toBe(Infinity);
    expect(Number(timings[0].duration)).toBe(8000);
    expect(timings[0].easing).toBe('linear');
  });
});

test.describe('Team Member photo rings under prefers-reduced-motion', () => {
  test('stay still', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/who-we-are/our-team/');
    const animations = await frame(page).locator('[data-component="brandmark-rings"] path').first().evaluate((path) => path.getAnimations().length);
    expect(animations).toBe(0);
  });
});
