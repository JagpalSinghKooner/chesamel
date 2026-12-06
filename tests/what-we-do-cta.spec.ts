import { expect, test } from '@playwright/test';

// #535: What We Do's closing call to action as live's. Read on chesamel.com
// with `node scripts/measure-live/measure.mjs /what-we-do/`, 6 Dec 2026: the
// text 20px/30px at 1440px and 14.44px/21.66px at 390px in grey
// rgb(127 132 140) (ours `muted-on-dark`, rgb(134 139 147), to pass AA: R2),
// the first button "About us" to /who-we-are/ in Indigo rgb(115 66 255), then
// "Let's Chat", 34px under the text and 14px apart. Its text and buttons are
// centred from 1440px and left on phones, as live's (`shots.mjs /what-we-do/`).
for (const { width, size, align } of [
  { width: 1440, size: 20, align: 'center' },
  { width: 390, size: 14.4375, align: 'left' },
]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
    test('What We Do call to action matches live', async ({ page }) => {
      await page.goto('/what-we-do/');
      const m = await page.evaluate(() => {
        const band = document.querySelector('[data-component="cta"]');
        const h = band?.querySelector('h2');
        if (!h) return null;
        const p = h.nextElementSibling as HTMLElement;
        const row = p.nextElementSibling as HTMLElement;
        const links = [...row.querySelectorAll('a')];
        const boxes = links.map((a) => a.getBoundingClientRect());
        const cs = getComputedStyle(p);
        return {
          heading: (h.textContent ?? '').trim(),
          size: parseFloat(cs.fontSize),
          line: parseFloat(cs.lineHeight),
          colour: cs.color,
          align: cs.textAlign,
          // Each button's arrow is a glyph after its label.
          labels: links.map((a) => (a.textContent ?? '').replace(/[↗\s]+/g, ' ').trim()),
          hrefs: links.map((a) => a.getAttribute('href')),
          firstFill: getComputedStyle(links[0]).backgroundColor,
          under: boxes[0].top - p.getBoundingClientRect().bottom,
          apart: boxes[1].left - boxes[0].right,
        };
      });
      expect(m, 'no call to action').not.toBeNull();
      expect(m!.heading).toBe('Want to transform your business?');
      expect(m!.size).toBeCloseTo(size, 1);
      expect(m!.line).toBeCloseTo(size * 1.5, 1);
      expect(m!.colour).toBe('rgb(134, 139, 147)');
      expect(align === 'center' ? ['center'] : ['left', 'start']).toContain(m!.align);
      expect(m!.labels).toEqual(['About us', "Let's Chat"]);
      expect(m!.hrefs).toEqual(['/who-we-are/', '/contact/']);
      expect(m!.firstFill).toBe('rgb(115, 66, 255)');
      expect(m!.under).toBeCloseTo(34, 0);
      expect(m!.apart).toBeCloseTo(14, 0);
    });
  });
}
