import { test, expect } from '@playwright/test';

// Ticket 565: Contact's Office cards take live's sizes, as
// `node scripts/measure-live/measure.mjs /contact/` printed on 7 Dec 2026:
//   - the name, h3 "Qatar Office" 30px/33px at 1440 and 24.4375px/26.8813px
//     at 390;
//   - the address, p "Office 16, M floor…" 20px/30px at 1440 and
//     14.4375px/21.6562px at 390;
//   - the photo, a 200px tall image (img 413x200, 351x200) shown in a figure
//     413x188 at 1440 and 351x160 at 390, an 11:5 box.

test.use({ reducedMotion: 'reduce' });

for (const { width, name, address } of [
  { width: 1440, name: ['30px', '33px'], address: ['20px', '30px'] },
  { width: 390, name: ['24.4375px', '26.8812px'], address: ['14.4375px', '21.6562px'] },
]) {
  test(`Office cards take live's name, address and photo sizes at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/contact/');
    const cards = page.locator('[data-component="office-card"]');
    await expect(cards).toHaveCount(4);
    for (const card of await cards.all()) {
      await card.scrollIntoViewIfNeeded();
      const sizes = await card.evaluate((el) => {
        const px = (v: string) => Math.round(parseFloat(v) * 100) / 100;
        const h = getComputedStyle(el.querySelector('h3')!);
        const a = getComputedStyle(el.querySelector('address')!);
        const img = el.querySelector('img')!;
        const frame = img.parentElement!.getBoundingClientRect();
        const photo = img.getBoundingClientRect();
        return {
          name: [px(h.fontSize), px(h.lineHeight)],
          address: [px(a.fontSize), px(a.lineHeight)],
          frame: { width: frame.width, height: frame.height },
          photoHeight: photo.height,
        };
      });
      const want = (pair: string[]) => pair.map((v) => Math.round(parseFloat(v) * 100) / 100);
      expect(sizes.name).toEqual(want(name));
      expect(sizes.address).toEqual(want(address));
      expect(sizes.photoHeight).toBe(200);
      // An 11:5 box: live's 413x188 and 351x160, within a pixel.
      expect(Math.abs(sizes.frame.height - (sizes.frame.width * 5) / 11)).toBeLessThanOrEqual(1);
    }
  });
}
