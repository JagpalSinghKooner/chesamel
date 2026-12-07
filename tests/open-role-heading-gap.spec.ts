import { expect, test } from '@playwright/test';

// The text after an open role's description heading starts under it (#412):
// a paragraph after "About Chesamel" on /careers/account-director/, a list
// after "Key Responsibilities" on /careers/account-based-marketing-manager-abm/.

const pages = [
  { path: '/careers/account-director/', heading: 'About Chesamel', next: 'P' },
  { path: '/careers/account-based-marketing-manager-abm/', heading: 'Key Responsibilities', next: 'UL' },
];

for (const { path, heading, next } of pages) {
  for (const width of [390, 1440, 2560]) {
    test(`an open role's ${next === 'UL' ? 'list' : 'text'} starts under "${heading}" at ${width}px (#412)`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(path);
      const h2 = page.locator('[data-role-body] h2', { hasText: heading });
      // The heading's foot and the top of what follows, read in one frame.
      const measured = await h2.evaluate((h) => {
        const after = h.nextElementSibling!;
        return { tag: after.tagName, gap: after.getBoundingClientRect().top - h.getBoundingClientRect().bottom };
      });
      expect(measured.tag).toBe(next);
      expect(measured.gap).toBeGreaterThanOrEqual(-1);
    });
  }
}
