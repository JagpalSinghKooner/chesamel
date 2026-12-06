import { test, expect, type Locator, type Page } from '@playwright/test';

// Ticket 519 (R2, the Project Manager's answer: "make the icon glyph pass 3:1
// where a box sits over a dark photo"): every visible Team Member icon box on
// Our Team (the first 4 cards; TeamCard is on no other page), at rest and while its photo is hovered, at 1440 and 390, shows its
// glyph at 3:1 or more against every pixel of the box as rendered, the glyph's
// own box (2px margin) and the box's 1px edge left out. The boxes are opaque,
// so the photo behind never shows through. The same measurement as
// tests/team-icon-contrast-live.spec.ts, which also reads live and runs by hand.

const lum = ([r, g, b]: number[]) => {
  const c = (v: number) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b);
};
const ratio = (a: number[], b: number[]) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

async function worstRatio(page: Page, box: Locator) {
  const info = await box.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const svg = el.querySelector('svg')!.getBoundingClientRect();
    return {
      r: { x: r.x, y: r.y, w: r.width, h: r.height },
      s: { x: svg.x - r.x, y: svg.y - r.y, w: svg.width, h: svg.height },
      glyph: getComputedStyle(el.querySelector('svg')!).color,
    };
  });
  const png = await page.screenshot({ clip: { x: info.r.x, y: info.r.y, width: info.r.w, height: info.r.h } });
  const px = await page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    return { w: img.width, h: img.height, d: Array.from(ctx.getImageData(0, 0, img.width, img.height).data) };
  }, png.toString('base64'));
  const glyph = (info.glyph.match(/\d+/g) ?? []).slice(0, 3).map(Number);
  const s = info.s;
  let worst = Infinity;
  for (let y = 1; y < px.h - 1; y++)
    for (let x = 1; x < px.w - 1; x++) {
      if (x >= s.x - 2 && x <= s.x + s.w + 2 && y >= s.y - 2 && y <= s.y + s.h + 2) continue;
      const k = (y * px.w + x) * 4;
      worst = Math.min(worst, ratio(glyph, [px.d[k], px.d[k + 1], px.d[k + 2]]));
    }
  return worst;
}

for (const width of [1440, 390]) {
  for (const state of ['at rest', 'with the photo hovered'] as const) {
    test(`Team Member icon glyphs pass 3:1 on every pixel of their box, ${state}, at ${width}`, async ({ page }) => {
      test.setTimeout(90_000);
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/who-we-are/our-team/');
      const photos = page.locator('[data-component="team-card"] [data-team-photo]').filter({ visible: true });
      const n = Math.min(await photos.count(), 4);
      expect(n).toBeGreaterThan(0);
      for (let i = 0; i < n; i++) {
        const photo = photos.nth(i);
        await photo.scrollIntoViewIfNeeded();
        const expected = state === 'at rest' ? 'rgb(219, 209, 247)' : 'rgb(155, 123, 250)';
        if (state === 'at rest') await page.mouse.move(0, 0);
        else await photo.hover({ position: { x: 150, y: 20 } });
        const boxes = photo.locator('a');
        for (let j = 0; j < (await boxes.count()); j++) {
          const box = boxes.nth(j);
          // Wait out the 300ms colour change.
          await expect(box).toHaveCSS('background-color', expected);
          await page.waitForTimeout(400);
          const worst = await worstRatio(page, box);
          expect(worst, `${await box.getAttribute('aria-label')}: glyph against its darkest or lightest box pixel`).toBeGreaterThanOrEqual(3);
        }
      }
    });
  }
}
