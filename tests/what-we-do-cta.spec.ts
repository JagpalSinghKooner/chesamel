import { expect, test } from '@playwright/test';

// #535: What We Do's closing call to action as live's. Read on chesamel.com
// with `node scripts/measure-live/measure.mjs /what-we-do/`, 6 Dec 2026: the
// text in grey rgb(127 132 140) (ours `muted-on-dark`, rgb(134 139 147), to
// pass AA: R2), the first button "About us" to /who-we-are/ in Indigo
// rgb(115 66 255), then "Let's Chat", under the text and side by side. Its
// text and buttons are centred from 1440px and left on phones, as live's
// (`shots.mjs /what-we-do/`).
for (const { width, align } of [
  { width: 1440, align: 'center' },
  { width: 390, align: 'left' },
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
          colour: cs.color,
          align: cs.textAlign,
          // Each button's arrow is a glyph after its label.
          labels: links.map((a) => (a.textContent ?? '').replace(/[↗\s]+/g, ' ').trim()),
          hrefs: links.map((a) => a.getAttribute('href')),
          firstFill: getComputedStyle(links[0]).backgroundColor,
          textBottom: p.getBoundingClientRect().bottom,
          firstTop: boxes[0].top,
          firstRight: boxes[0].right,
          secondLeft: boxes[1].left,
        };
      });
      expect(m, 'no call to action').not.toBeNull();
      expect(m!.heading).toBe('Want to transform your business?');
      expect(m!.colour).toBe('rgb(134, 139, 147)');
      expect(align === 'center' ? ['center'] : ['left', 'start']).toContain(m!.align);
      // Live's curly apostrophe since #779.
      expect(m!.labels).toEqual(['About us', 'Let’s Chat']);
      expect(m!.hrefs).toEqual(['/who-we-are/', '/contact/']);
      expect(m!.firstFill).toBe('rgb(115, 66, 255)');
      // The buttons sit under the text, side by side.
      expect(m!.firstTop).toBeGreaterThanOrEqual(m!.textBottom);
      expect(m!.secondLeft).toBeGreaterThanOrEqual(m!.firstRight);
    });
  });
}
