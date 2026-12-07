import { expect, test } from '@playwright/test';

// Live's first Case Study body heading has no space above it, so at 1440px
// it sits level with the side column's "/ date" (#525; both y 0 in `node
// scripts/measure-live/measure.mjs /case-studies/the-founders-story-for-google-cloud/`,
// 6 Dec 2026).
test("a Case Study's first body h2 sits level with the side column at 1440px (#525)", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/case-studies/the-founders-story-for-google-cloud/');
  const h2 = page.locator('[data-case-study-body] h2').first();
  await expect(h2).toHaveText('The Story');
  const offset = await h2.evaluate((el) => {
    const dt = document.querySelector('dt')!;
    return el.getBoundingClientRect().top - dt.getBoundingClientRect().top;
  });
  expect(Math.abs(offset)).toBeLessThanOrEqual(1);
});
