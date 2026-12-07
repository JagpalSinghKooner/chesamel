// Ticket 786: every Pillar's "Start with an Exploratory Assessment" heading,
// on its dark band beside the photo, is live's off-white rgb(245 245 245), not
// white (`colours.mjs --widths=1440` on the four Pillars, 7 Dec 2026:
// h2.has-neutral-off-white-color, text 245,245,245 on 20,31,38). Systango's
// photo intro sits on a light band and keeps the light heading colour.
// Colours only: sizes follow ADR-0015.
import { expect, test } from '@playwright/test';

const OFF_WHITE = 'rgb(245, 245, 245)';

const pillars = [
  '/services/digital-transformation/',
  '/services/marketing-engine/',
  '/services/hybrid-workforce/',
  '/services/investment-impact-transformation/',
];

for (const path of pillars) {
  test(`${path} "Start with an Exploratory Assessment" is live’s off-white`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 2, name: 'Start with an Exploratory Assessment', exact: true })).toHaveCSS('color', OFF_WHITE);
  });
}

test('Systango’s photo intro on a light band keeps the light heading colour', async ({ page }) => {
  await page.goto('/systango-partnership/');
  await expect(page.getByRole('heading', { level: 2, name: 'A Strategic Partnership for True Transformation', exact: true })).not.toHaveCSS('color', OFF_WHITE);
});
