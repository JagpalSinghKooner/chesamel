import { expect, test } from '@playwright/test';

// #896: Systango's paragraphs use live's curly apostrophes. `text.mjs
// /systango-partnership/` on live, 8 Dec 2026, printed
// `P: We’ve joined forces …`, `P: … combines Systango’s engineering expertise
// with Chesamel’s go-to-market execution.`, `P: Technology is only valuable
// when it’s used. …` and `P: Let’s discuss how our partnership …`.
const phrases = [
  'We’ve joined forces',
  'Systango’s engineering expertise with Chesamel’s go-to-market',
  'only valuable when it’s used',
  'Let’s discuss how our partnership',
];

test.describe('/systango-partnership/ apostrophes', () => {
  test('paragraphs read live’s curly apostrophes, never straight ones', async ({ page }) => {
    await page.goto('/systango-partnership/');
    const main = page.locator('main');
    for (const phrase of phrases) {
      await expect(main.getByText(phrase)).toHaveCount(1);
      await expect(main.getByText(phrase.replaceAll('’', "'"))).toHaveCount(0);
    }
  });
});
