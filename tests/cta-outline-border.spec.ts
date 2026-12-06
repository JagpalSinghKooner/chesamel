import { expect, test } from '@playwright/test';

// #536: the closing call to action's "Let's Chat" border. Live's is
// rgb(61 69 77) on the band's rgb(20 31 38) (`node scripts/measure-live/
// measure.mjs /careers/`, 6 Dec 2026), about 1.7:1. The Project Manager chose
// "a border that passes 3:1 against the dark band, as close to live's colour
// as passes" (R2): live's colour lifted evenly to rgb(97 105 113). One step
// darker, rgb(96 104 112), falls under 3:1, which this checks too.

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

test('one step closer to live would fail 3:1', () => {
  expect(ratio([97, 105, 113], [20, 31, 38])).toBeGreaterThanOrEqual(3);
  expect(ratio([96, 104, 112], [20, 31, 38])).toBeLessThan(3);
});

for (const width of [390, 1440]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
    for (const path of ['/careers/', '/what-we-do/']) {
      test(`${path} "Let's Chat" border passes 3:1 against the band`, async ({ page }) => {
        await page.goto(path);
        const m = await page.evaluate(() => {
          const band = document.querySelector('[data-component="cta"]') as HTMLElement | null;
          const link = [...(band?.querySelectorAll('a') ?? [])].find((a) => /Let.s Chat/.test(a.textContent ?? ''));
          if (!band || !link) return null;
          const s = getComputedStyle(link);
          return { border: s.borderTopColor, width: s.borderTopWidth, band: getComputedStyle(band).backgroundColor };
        });
        expect(m, 'no "Let\'s Chat" in the call to action').not.toBeNull();
        expect(m!.width).toBe('1px');
        expect(rgb(m!.border)).toEqual([97, 105, 113]);
        expect(rgb(m!.band)).toEqual([20, 31, 38]);
        expect(ratio(rgb(m!.border), rgb(m!.band))).toBeGreaterThanOrEqual(3);
      });
    }
  });
}
