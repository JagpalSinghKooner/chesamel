import { expect, test } from '@playwright/test';

// An open role's "/ about the job" opening is its description's first 55
// words then "…", as live's WordPress excerpt (#385). Live's text, from `node
// scripts/measure-live/text.mjs /careers/account-director/` on 5 Dec 2026,
// ends "expanding our relationships across client organisations. You…", and
// `measure.mjs /careers/account-director/` puts it 211px tall on phones
// (9 lines of 23.37px) and 230px at 1440px (9 lines of 25.6px).
const ending = 'expanding our relationships across client organisations. You…';

for (const { width, lineHeight } of [
  { width: 1440, lineHeight: 25.6 },
  { width: 390, lineHeight: 23.37 },
]) {
  test(`an open role's opening is its first 55 words and wraps to live's 9 lines at ${width}px (#385)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/careers/account-director/');

    const opening = page.locator('#about-the-job + p');
    const text = (await opening.textContent())!.trim();
    expect(text.endsWith(ending)).toBe(true);
    expect(text.split(/\s+/)).toHaveLength(55);

    const box = (await opening.boundingBox())!;
    expect(Math.round(box.height / lineHeight)).toBe(9);
  });
}
