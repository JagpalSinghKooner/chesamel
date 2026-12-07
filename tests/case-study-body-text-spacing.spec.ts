import { expect, test } from '@playwright/test';

// A Case Study's body keeps live's list after "We needed to:" (#526): a
// bulleted list of four items, from `node scripts/measure-live/measure.mjs
// /case-studies/the-founders-story-for-google-cloud/` on 6 Dec 2026.
for (const width of [1440, 390]) {
  test(`a Case Study's body lists four items after "We needed to:" at ${width}px (#526)`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/case-studies/the-founders-story-for-google-cloud/');
    const m = await page.locator('[data-case-study-body]').evaluate((body) => {
      const ps = [...body.children].filter((el) => el.tagName === 'P');
      const needed = ps.find((p) => p.textContent!.trim() === 'We needed to:')!;
      const list = needed.nextElementSibling!;
      return { listTag: list.tagName, items: list.querySelectorAll(':scope > li').length };
    });
    expect(m.listTag).toBe('UL');
    expect(m.items).toBe(4);
  });
}
