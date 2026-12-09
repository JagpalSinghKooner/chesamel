// Ticket 902: every place live labels the Investments Pillar reads what live
// shows there (the Project Manager, 8 and 9 Dec 2026). Tags, the Insight
// label, the Insights filter and the Pillar page's breadcrumb read
// "Investments & Sustainable Transformation"; the Pillar page's hero keeps
// "Investments & Impact Transformation". Checked with `node
// scripts/measure-live/text.mjs /services/investment-impact-transformation/
// /insights/blog/ /transparency-pays-off-heres-why/ /case-studies/smart-grid-ai/`,
// 9 Dec 2026.
import { expect, test } from '@playwright/test';

const label = 'Investments & Sustainable Transformation';
const hero = 'Investments & Impact Transformation';

test('the Pillar page: hero keeps live’s Impact, breadcrumb and card tags read Sustainable', async ({ page }) => {
  await page.goto('/services/investment-impact-transformation/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(hero);
  await expect(page.locator('[data-breadcrumb] li').last()).toHaveText(label);
  const tags = page.locator('[data-component="case-study-slider"] [data-tag]');
  await expect(tags).toHaveCount(2);
  for (const tag of await tags.all()) await expect(tag).toHaveText(label);
});

test('a Blog Post’s label and its Services provided link read Sustainable', async ({ page }) => {
  await page.goto('/transparency-pays-off-heres-why/');
  await expect(page.getByText(`/ ${label}`, { exact: true }).first()).toBeAttached();
  await expect(page.getByText('Investment & Impact Transformation', { exact: true })).toHaveCount(0);
});

test('the Insights filter names the Pillar as live’s', async ({ page }) => {
  await page.goto('/insights/blog/');
  await expect(page.locator('[data-filter="pillar"] button', { hasText: label })).toHaveCount(1);
});
