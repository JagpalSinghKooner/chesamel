import { expect, test, type Locator } from '@playwright/test';

// #1093: Our Network's "Partner with us" is live's outline button on the
// dark band, not a filled one. `node scripts/measure-live/colours.mjs
// --widths=1440 /who-we-are/network/` on live, 9 Dec 2026, printed `text
// 181,186,191 on 20,31,38 20px w600` and `border 61,69,77` for it, and `node
// scripts/measure-live/motion.mjs "--select=a[href*='contact']"
// /who-we-are/network/` printed, hovered, `color rgb(181, 186, 191) ->
// rgb(255, 255, 255); backgroundColor rgba(0, 0, 0, 0) -> rgb(0, 0, 0)`,
// its ↗ in Indigo (stroke #7342FF) at rest and hovered. The border is
// `cta-outline-border`, live's grey lifted to pass 3:1 on this band, as the
// Project Manager settled for "Let's Chat" on #536 (R2).

const rgb = (s: string) => (s.match(/\d+(\.\d+)?/g) ?? []).slice(0, 4).map(Number);

const look = (link: Locator) =>
  link.evaluate((a) => {
    const s = getComputedStyle(a);
    const arrow = a.querySelector('[aria-hidden="true"]');
    return {
      color: s.color,
      background: s.backgroundColor,
      border: s.borderTopColor,
      borderWidth: s.borderTopWidth,
      arrow: arrow ? getComputedStyle(arrow).color : '',
    };
  });

for (const width of [390, 1440]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });

    test('"Partner with us" is an outline button in live\'s grey, black with white text hovered', async ({ page }) => {
      await page.goto('/who-we-are/network/');
      const link = page.getByRole('region', { name: 'Our Partner Brands' }).getByRole('link', { name: /^Partner with us/ });
      await link.scrollIntoViewIfNeeded();

      const rest = await look(link);
      expect(rgb(rest.color)).toEqual([181, 186, 191]);
      expect(rgb(rest.background)).toEqual([0, 0, 0, 0]);
      expect(rgb(rest.border)).toEqual([97, 105, 113]);
      expect(rest.borderWidth).not.toBe('0px');
      expect(rgb(rest.arrow)).toEqual([115, 66, 255]);

      await link.hover();
      await expect.poll(async () => rgb((await look(link)).background)).toEqual([0, 0, 0]);
      const hovered = await look(link);
      expect(rgb(hovered.color)).toEqual([255, 255, 255]);
      expect(rgb(hovered.border)).toEqual([0, 0, 0]);
      expect(rgb(hovered.arrow)).toEqual([115, 66, 255]);
    });
  });
}
