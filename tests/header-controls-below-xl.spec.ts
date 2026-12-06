import { test, expect } from '@playwright/test';

// From 1024px the header's controls (the Qatar link, search and "Let’s Talk")
// are live's 256px across, 285px from 1280px (ticket 503). Live, read with
// Playwright on /what-we-do/ on 6 Dec 2026: `navigation-extras` `w 256.0 gap
// 4px` at 1024px and 1100px, Qatar `w 104.0 … pad 14px 16px`, "Let’s Talk"
// `w 96.0 … pad 16px`; at 1280px and 1440px `w 285.0 gap 12px`, Qatar `w
// 111.0 … pad 14px 19px`, "Let’s Talk" `w 102.0 … pad 16px 19px`; search 48px
// throughout; the text 15.4643px at 1024px, 15.9947px at 1279px (where
// Qatar is `w 105.0`), 16px at 1440px. Live steps to 8px apart (264px) at
// 1150px, which has no Tailwind breakpoint (R4), so ours stays 4px apart to
// 1279px (257px there, live's 265px).
const cases = [
  { width: 1024, across: 256, qatar: 104, talk: 96, gap: 4, font: 15.4643 },
  { width: 1279, across: 257, qatar: 105, talk: 96, gap: 4, font: 15.9947 },
  { width: 1280, across: 285, qatar: 111, talk: 102, gap: 12, font: 15.9968 },
  { width: 1440, across: 285, qatar: 111, talk: 102, gap: 12, font: 16 },
];

for (const path of ['/what-we-do/', '/contact/', '/']) {
  for (const c of cases) {
    test(`${path} header controls are ${c.across}px across at ${c.width}px`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.setViewportSize({ width: c.width, height: 900 });
      await page.goto(path);
      // Every box from one frame.
      const box = await page.evaluate(() => {
        const header = document.querySelector('[data-header]')!;
        const links = [...header.querySelectorAll('a')];
        const q = links.find((a) => /Qatar/.test(a.textContent ?? ''))!.getBoundingClientRect();
        const t = links.find((a) => (a.textContent ?? '').trim() === 'Let’s Talk')!.getBoundingClientRect();
        const s = header.querySelector('[aria-label="Search"]')!.getBoundingClientRect();
        const font = parseFloat(getComputedStyle(links.find((a) => /Qatar/.test(a.textContent ?? ''))!).fontSize);
        return { q: q.width, s: s.width, t: t.width, across: t.right - q.left, gap: s.left - q.right, font };
      });
      expect(box.font).toBeCloseTo(c.font, 2);
      expect(Math.round(box.q)).toBe(c.qatar);
      expect(Math.round(box.s)).toBe(48);
      expect(Math.round(box.t)).toBe(c.talk);
      expect(Math.round(box.gap)).toBe(c.gap);
      expect(Math.round(box.across)).toBe(c.across);
    });
  }
}
