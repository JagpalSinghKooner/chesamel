// Ticket 1152: a Service page's "Our process" quote has live's "Find out more"
// button to /contact/ under it, as live's. AI Solutions & Implementations'
// quote (under "How we work") has "Let’s Chat" on live instead, so this checks
// only that it shows no "Find out more" (its Let’s Chat is a follow-up). Checked with
// `node scripts/measure-live/text.mjs /services/<pillar>/<service>/`, 9 Dec 2026.
import { expect, test } from '@playwright/test';
import { contentFiles } from '../src/lib/content-addresses';

const noFindOutMore = '/services/ai-machine-learning/ai-solutions-implementations/';
// Live's placeholder quote is left out on these (docs/changes-from-live.md),
// but its button stays, in the same place with no quote above it (the Project
// Manager, 9 Dec 2026).
const noQuote = ['/services/marketing-engine/customer-experience-engagement/', '/services/ai-machine-learning/foundation-enablement/'];
const services = [...contentFiles('services').keys()];

test('every Service page is covered', () => {
  expect(services.length).toBe(18);
});

for (const path of services) {
  const expected = path === noFindOutMore ? 0 : 1;
  for (const width of [390, 1440]) {
    test(`${path} at ${width}px: the quote has ${expected ? 'live’s Find out more button' : 'no Find out more button, as live'}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(path);
      const section = page.locator('[data-component="section-points"]');
      await expect(section.locator('[data-component="quote-line"]')).toHaveCount(noQuote.includes(path) ? 0 : 1);
      const button = section.getByRole('link', { name: 'Find out more' }).locator('visible=true');
      await expect(button).toHaveCount(expected);
      if (expected) await expect(button).toHaveAttribute('href', '/contact/');
    });
  }
}
