import { expect, test } from '@playwright/test';

// The breadcrumb's slash is live's grey at half opacity (#398): live strokes
// it rgb(127 132 140) (`node scripts/measure-live/colours.mjs
// /insights/our-work/`: `svg-stroke 127,132,140 x2` at y458) with
// `opacity="0.5"` on its path (#368's probe), whatever colour the steps are.
for (const path of ['/insights/our-work/', '/careers/account-director/']) {
  test(`${path}'s breadcrumb slashes are rgb(127 132 140) at half opacity`, async ({ page }) => {
    await page.goto(path);
    const slashes = page.locator('[data-breadcrumb] svg[data-icon="breadcrumb-slash"]');
    expect(await slashes.count()).toBeGreaterThan(0);
    const styles = await slashes.evaluateAll((svgs) =>
      svgs.map((svg) => {
        const s = getComputedStyle(svg);
        return { color: s.color, opacity: s.opacity };
      }),
    );
    for (const s of styles) expect(s).toEqual({ color: 'rgb(127, 132, 140)', opacity: '0.5' });
  });
}
