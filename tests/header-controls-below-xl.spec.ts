import { test, expect } from '@playwright/test';

// From 1024px the header's controls (the Qatar link, search and "Let’s Talk")
// sit in one row in live's order (ticket 503). Their sizes and spacing follow
// Tailwind's standard steps (ADR-0015), so only the order is checked.
for (const path of ['/what-we-do/', '/contact/', '/']) {
  for (const width of [1024, 1279, 1280, 1440]) {
    test(`${path} header controls sit Qatar, search, "Let’s Talk" at ${width}px`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.setViewportSize({ width, height: 900 });
      await page.goto(path);
      // Every box from one frame.
      const box = await page.evaluate(() => {
        const header = document.querySelector('[data-header]')!;
        const links = [...header.querySelectorAll('a')];
        const q = links.find((a) => /Qatar/.test(a.textContent ?? ''))!.getBoundingClientRect();
        const t = links.find((a) => (a.textContent ?? '').trim() === 'Let’s Talk')!.getBoundingClientRect();
        const s = header.querySelector('[aria-label="Search"]')!.getBoundingClientRect();
        return { qRight: q.right, sLeft: s.left, sRight: s.right, tLeft: t.left };
      });
      expect(box.sLeft).toBeGreaterThanOrEqual(box.qRight);
      expect(box.tLeft).toBeGreaterThanOrEqual(box.sRight);
    });
  }
}
