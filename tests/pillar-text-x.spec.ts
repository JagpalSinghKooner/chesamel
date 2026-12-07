import { expect, test } from '@playwright/test';

// #543: from 1024px "How we add value" and its text sit beside the Pillar
// cards, to their right, as live's row does (cards first, text after).

for (const width of [1024, 1280, 1440, 1920]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
    for (const path of ['/', '/insights/our-work/']) {
      test(`${path} "How we add value" sits to the right of the Pillar cards`, async ({ page }) => {
        await page.goto(path);
        const box = await page.evaluate(() => {
          const h = document.getElementById('how-we-add-value');
          const text = h?.parentElement;
          const row = text?.parentElement;
          const cards = row?.querySelector('ul[aria-label="Pillars"]');
          if (!h || !text || !row || !cards) return null;
          return {
            heading: h.getBoundingClientRect().left,
            text: text.getBoundingClientRect().left,
            cards: cards.getBoundingClientRect().right,
          };
        });
        expect(box, 'no "How we add value" row').not.toBeNull();
        const { heading, text, cards } = box!;
        expect(heading).toBeGreaterThanOrEqual(cards);
        expect(text).toBeGreaterThanOrEqual(cards);
      });
    }
  });
}
