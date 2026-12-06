import { expect, test } from '@playwright/test';

// #543: from 1024px "How we add value" and its text start where live's do.
// Live's row puts the Pillar cards in 58% of it and the text in 35%, 7% apart,
// so the text starts 65% of the row in: x 912 at 1440px (row x 80, 1280 wide),
// 1152 at 1920px (row x 320). Read on chesamel.com with
// `node scripts/measure-live/measure.mjs --widths=1024,1248,1440,1920 /`,
// 6 Dec 2026 (h2 x 650, 792, 912 and 1152; card grid 535, 651, 742 and 742
// wide; buttons row 323, 393, 448 and 448 wide).
const liveX: Record<number, number> = { 1440: 912, 1920: 1152 };

for (const width of [1024, 1280, 1440, 1920]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
    for (const path of ['/', '/insights/our-work/']) {
      test(`${path} "How we add value" starts 65% into its row`, async ({ page }) => {
        await page.goto(path);
        const box = await page.evaluate(() => {
          const h = document.getElementById('how-we-add-value');
          const text = h?.parentElement;
          const row = text?.parentElement;
          const cards = row?.querySelector('ul[aria-label="Pillars"]');
          if (!h || !text || !row || !cards) return null;
          const style = getComputedStyle(row);
          const left = row.getBoundingClientRect().left + parseFloat(style.paddingLeft);
          const inner = row.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
          return {
            inner,
            x: h.getBoundingClientRect().left,
            heading: h.getBoundingClientRect().left - left,
            text: text.getBoundingClientRect().left - left,
            cards: cards.getBoundingClientRect().width,
            textWidth: text.getBoundingClientRect().width,
          };
        });
        expect(box, 'no "How we add value" row').not.toBeNull();
        const { inner, x, heading, text, cards, textWidth } = box!;
        expect(heading).toBeCloseTo(inner * 0.65, 0);
        expect(text).toBeCloseTo(inner * 0.65, 0);
        expect(cards).toBeCloseTo(inner * 0.58, 0);
        expect(textWidth).toBeCloseTo(inner * 0.35, 0);
        if (liveX[width]) expect(Math.abs(x - liveX[width])).toBeLessThanOrEqual(1);
      });
    }
  });
}
