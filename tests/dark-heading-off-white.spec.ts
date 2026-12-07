// Ticket 774: an Industry's experience heading and every dark Case Study
// slider's heading are live's off-white rgb(245 245 245), not white
// (`colours.mjs --widths=1440 /industries/finance/
// /case-studies/business-intelligence-in-finance/ /insights/podcasts/`:
// text 245,245,245 on 20,31,38). Other dark headings, such as the closing
// "Ready to get started?", stay white, as live's (text 255,255,255 on the
// same band). Colours only: sizes follow ADR-0015.
import { expect, test } from '@playwright/test';

const OFF_WHITE = 'rgb(245, 245, 245)';
const WHITE = 'rgb(255, 255, 255)';

const offWhite: Array<[string, string]> = [
  ['/industries/finance/', 'Helping finance grow'],
  ['/industries/finance/', 'Our Work'],
  ['/case-studies/business-intelligence-in-finance/', 'Our Related Case Studies'],
  ['/insights/podcasts/', 'Customer stories'],
];

for (const [path, name] of offWhite) {
  test(`${path} "${name}" is live’s off-white`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 2, name, exact: true })).toHaveCSS('color', OFF_WHITE);
  });
}

test('the closing "Ready to get started?" on an Industry stays white, as live’s', async ({ page }) => {
  await page.goto('/industries/finance/');
  await expect(page.getByRole('heading', { level: 2, name: 'Ready to get started?', exact: true })).toHaveCSS('color', WHITE);
});

test('a light Case Study slider’s heading keeps the light heading colour', async ({ page }) => {
  await page.goto('/insights/our-work/');
  await expect(page.getByRole('heading', { level: 2, name: 'Latest Work', exact: true })).not.toHaveCSS('color', OFF_WHITE);
});
