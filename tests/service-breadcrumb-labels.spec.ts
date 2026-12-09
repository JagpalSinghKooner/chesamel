// Ticket 1149: a Service page's breadcrumb reads live's steps where they
// differ from its Pillar and its H1 (merged with #1150 and #1151). Read with
// `node scripts/measure-live/text.mjs /services/<pillar>/<service>/` on all 18
// Service pages, 9 Dec 2026:
// - the last step reads live's label on 6 pages, not the H1;
// - the Digital Transformation pages' middle step reads "Digital Evolution",
//   linked on live to /services/digital-evolution/, which redirects to
//   /services/digital-transformation/ (public/_redirects), so ours links there;
// - CoE and Learning Academy have no Pillar step: Home, What We Do, the page.
import { expect, test } from '@playwright/test';

const home = { label: 'Home', href: '/' };
const whatWeDo = { label: 'What We Do', href: '/what-we-do/' };
const evolution = { label: 'Digital Evolution', href: '/services/digital-transformation/' };

const pages: { path: string; steps: { label: string; href?: string }[] }[] = [
  {
    path: '/services/bi-data-analytics/solutions-insights/',
    steps: [home, whatWeDo, { label: 'BI & Data Analytics', href: '/services/bi-data-analytics/' }, { label: 'BI Solution Development and Deployment' }],
  },
  { path: '/services/digital-transformation/digital-experience-customer-engagement/', steps: [home, whatWeDo, evolution, { label: 'Digital Experience & Customer Engagement' }] },
  { path: '/services/digital-transformation/digital-strategy-and-transformation/', steps: [home, whatWeDo, evolution, { label: 'Digital Strategy and Transformation' }] },
  { path: '/services/digital-transformation/emerging-technologies-innovation/', steps: [home, whatWeDo, evolution, { label: 'Emerging Technologies & Innovation' }] },
  { path: '/services/hybrid-workforce/hr-transformation-technology/', steps: [home, whatWeDo, { label: 'CoE' }] },
  { path: '/services/hybrid-workforce/leadership-development-coaching/', steps: [home, whatWeDo, { label: 'Learning Academy' }] },
  {
    path: '/services/investment-impact-transformation/social-governance/',
    steps: [home, whatWeDo, { label: 'ESG Solutions', href: '/services/digital-transformation/' }, { label: 'Social & Governance' }],
  },
  {
    path: '/services/investment-impact-transformation/strategy-integration/',
    steps: [home, whatWeDo, { label: 'ESG Solutions' }, { label: 'Strategy & Integration' }],
  },
  {
    path: '/services/marketing-engine/digital-marketing-analytics/',
    steps: [home, whatWeDo, { label: 'Marketing Engine', href: '/services/marketing-engine/' }, { label: 'Digital Marketing & Analytics' }],
  },
];

for (const { path, steps } of pages) {
  test(`${path}: the breadcrumb reads live's steps`, async ({ page }) => {
    await page.goto(path);
    const items = page.locator('[data-breadcrumb] [data-slot="breadcrumb-item"]');
    await expect(items).toHaveText(steps.map((s) => s.label));
    for (const [i, { href }] of steps.entries()) {
      const link = items.nth(i).locator('a');
      if (href) await expect(link).toHaveAttribute('href', href);
      else await expect(link).toHaveCount(0);
    }
  });
}

test('a Service page whose live step matches its H1 keeps its H1 there', async ({ page }) => {
  await page.goto('/services/ai-machine-learning/ai-strategy-advisory/');
  await expect(page.locator('[data-breadcrumb] [data-slot="breadcrumb-item"]').last()).toHaveText('AI Strategy & Advisory');
});
