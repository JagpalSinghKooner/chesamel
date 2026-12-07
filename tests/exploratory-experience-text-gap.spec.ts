import { expect, test } from '@playwright/test';

// #482: two Sections' heading, each followed by its text, as live's
// ("Start with an Exploratory Assessment" and an Industry's experience band).
// The gap between them follows Tailwind's steps (ADR-0015), so isn't checked.
const cases = [
  { path: '/what-we-do/', heading: 'Start with an Exploratory Assessment' },
  { path: '/services/digital-transformation/', heading: 'Start with an Exploratory Assessment' },
  { path: '/services/hybrid-workforce/', heading: 'Start with an Exploratory Assessment' },
  { path: '/services/marketing-engine/', heading: 'Start with an Exploratory Assessment' },
  { path: '/services/investment-impact-transformation/', heading: 'Start with an Exploratory Assessment' },
  { path: '/industries/finance/', heading: 'Helping finance grow' },
  { path: '/industries/energy/', heading: "Tech for tomorrow's planet" },
];

test.use({ reducedMotion: 'reduce' });

for (const { path, heading } of cases) {
  test(`${path} "${heading}" text sits under the heading`, async ({ page }) => {
    await page.goto(path);
    const below = await page.evaluate((name) => {
      const h = [...document.querySelectorAll('h2')].find((el) => (el.textContent ?? '').replace(/\s+/g, ' ').trim() === name);
      if (!h) return null;
      // The heading stands alone in its <hgroup>; the text follows it.
      const p = (h.closest('hgroup') ?? h).nextElementSibling!;
      return p.getBoundingClientRect().top >= h.getBoundingClientRect().bottom - 1;
    }, heading);
    expect(below, `no heading "${heading}"`).not.toBeNull();
    expect(below).toBe(true);
  });
}
