// Ticket 891: What We Do's "Our work" slider holds live's 3 newest Case
// Studies, not 6. #854's Brief (`measure.mjs --widths=1440 /what-we-do/`,
// 7 Dec 2026) found live's swiper holding 3 slides: "Google Financial Services
// Se…", "Google Partnership Kickstart…", "Financial Services Community…".
// Content and order only: sizes follow ADR-0015.
import { expect, test } from '@playwright/test';

test.use({ reducedMotion: 'reduce' });

test('What We Do’s "Our work" slider holds live’s 3 newest Case Studies, newest first', async ({ page }) => {
  await page.goto('/what-we-do/');
  const cards = page.locator('[data-component="case-study-slider"] a[data-component="case-study-card"]');
  const hrefs = await cards.evaluateAll((links) => links.map((a) => a.getAttribute('href')));
  expect(hrefs).toEqual([
    '/case-studies/google-financial-services-series/',
    '/case-studies/google-partnership-kickstart-2026-wembley/',
    '/case-studies/financial-services-community-inaugural-event/',
  ]);
});
