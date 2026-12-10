// Ticket 1092: an Investments Service page's breadcrumb middle step reads
// live's "ESG Solutions", not the Pillar's title (the Project Manager, 9 Dec
// 2026: "copy live"). Live links it to /services/digital-evolution/ on two of
// the three pages and not at all on Strategy and Integration; that old address
// redirects to /services/digital-transformation/ (public/_redirects), so ours
// links there directly. Checked with `node scripts/measure-live/text.mjs
// /services/investment-impact-transformation/<service>/`, 9 Dec 2026.
import { expect, test } from '@playwright/test';

const pages = [
  { path: '/services/investment-impact-transformation/environmental-sustainability/', href: '/services/digital-transformation/' },
  { path: '/services/investment-impact-transformation/social-governance/', href: '/services/digital-transformation/' },
  { path: '/services/investment-impact-transformation/strategy-integration/', href: undefined },
];

for (const { path, href } of pages) {
  test(`${path}: the middle step reads ESG Solutions, as live's`, async ({ page }) => {
    await page.goto(path);
    const steps = page.locator('[data-breadcrumb] [data-slot="breadcrumb-item"]');
    await expect(steps).toHaveCount(4);
    await expect(steps.nth(0)).toHaveText('Home');
    await expect(steps.nth(1)).toHaveText('What We Do');
    const middle = steps.nth(2);
    await expect(middle).toHaveText('ESG Solutions');
    const link = middle.locator('a');
    if (href) await expect(link).toHaveAttribute('href', href);
    else await expect(link).toHaveCount(0);
  });
}

test('another Pillar’s Service page keeps its Pillar as the middle step', async ({ page }) => {
  await page.goto('/services/marketing-engine/marketing-strategy-planning/');
  const middle = page.locator('[data-breadcrumb] [data-slot="breadcrumb-item"]').nth(2);
  await expect(middle).toHaveText('Marketing Engine');
  await expect(middle.locator('a')).toHaveAttribute('href', '/services/marketing-engine/');
});
