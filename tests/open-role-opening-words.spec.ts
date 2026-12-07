import { expect, test } from '@playwright/test';

// An open role's "/ about the job" opening is its description's first 55
// words then "…", as live's WordPress excerpt (#385). Live's text, from `node
// scripts/measure-live/text.mjs /careers/account-director/` on 5 Dec 2026,
// ends "expanding our relationships across client organisations. You…".
const ending = 'expanding our relationships across client organisations. You…';

for (const width of [1440, 390]) {
  test(`an open role's opening is its first 55 words at ${width}px (#385)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/careers/account-director/');

    const opening = page.locator('#about-the-job + p');
    const text = (await opening.textContent())!.trim();
    expect(text.endsWith(ending)).toBe(true);
    expect(text.split(/\s+/)).toHaveLength(55);
  });
}
