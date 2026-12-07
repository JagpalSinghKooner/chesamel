import { expect, test } from '@playwright/test';

// #698: a Pillar's "Book Your … Exploratory Assessment" outline button on the
// dark "Start with an Exploratory Assessment" band. Live's text is grey
// rgb(127 132 140) with a rgb(181 186 191) border on the band's rgb(20 31 38)
// (`node scripts/measure-live/measure.mjs /services/digital-transformation/
// /services/hybrid-workforce/`, 7 Dec 2026): about 4.4:1, under AA's 4.5:1
// for 20px semibold text. The Project Manager kept ours (R2, 7 Dec 2026):
// white text and the `button-outline-border` grey, rgb(127 132 140).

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
const rgb = (s: string) => (s.match(/\d+(\.\d+)?/g) ?? []).slice(0, 3).map(Number);

test("live's grey text fails AA on the band", () => {
  expect(ratio([127, 132, 140], [20, 31, 38])).toBeLessThan(4.5);
  expect(ratio([255, 255, 255], [20, 31, 38])).toBeGreaterThanOrEqual(4.5);
});

const pillars = ['digital-transformation', 'hybrid-workforce', 'investment-impact-transformation', 'marketing-engine'];

for (const width of [390, 1440]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
    for (const slug of pillars) {
      test(`/services/${slug}/ keeps white text and our outline border`, async ({ page }) => {
        await page.goto(`/services/${slug}/`);
        const m = await page.evaluate(() => {
          const link = [...document.querySelectorAll('a')].find((a) => /^Book Your .*Exploratory Assessment/.test(a.textContent?.trim() ?? ''));
          if (!link) return null;
          let el: HTMLElement | null = link.parentElement;
          let band = 'rgba(0, 0, 0, 0)';
          while (el) {
            const bg = getComputedStyle(el).backgroundColor;
            if (bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') {
              band = bg;
              break;
            }
            el = el.parentElement;
          }
          const s = getComputedStyle(link);
          return { text: s.color, border: s.borderTopColor, band };
        });
        expect(m, 'no "Book Your … Exploratory Assessment" button').not.toBeNull();
        expect(rgb(m!.text)).toEqual([255, 255, 255]);
        expect(rgb(m!.border)).toEqual([127, 132, 140]);
        expect(rgb(m!.band)).toEqual([20, 31, 38]);
        expect(ratio(rgb(m!.text), rgb(m!.band))).toBeGreaterThanOrEqual(4.5);
      });
    }
  });
}
