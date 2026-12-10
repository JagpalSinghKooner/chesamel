import { test, expect } from '@playwright/test';

// #718: on a slow page a Section could slide from shown to hidden just after
// load. The reveal script (Base.astro) runs only at the end of <body>, and the
// Sections used to be hidden only once it marked them `data-reveal`: one
// painted before then was shown, then faded and slid back down, out of view.
// #556 caught What We Do's brands band mid-slide with no `data-in-view`.
//
// To be a slow page on purpose, this holds the reveal script back until the
// test runs it, so the page is painted first, as a slow one is.

const page_ = '/what-we-do/';
const MARK = "document.querySelectorAll('main > :not(:first-child)')";

// Holding the script back rewrites it, so its hash no longer matches the
// enforcing Content Security Policy (#1211), which would block it. This test is
// about the reveal, not the policy: the browser skips the policy here.
test.use({ bypassCSP: true });

test('a Section is never shown, then hidden, when the reveal script runs late', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route(`**${page_}`, async (route) => {
    const response = await route.fetch();
    const html = await response.text();
    const at = html.indexOf(MARK);
    expect(at, 'the reveal script is in the page').toBeGreaterThan(-1);
    const open = html.indexOf('>', html.lastIndexOf('<script', at)) + 1;
    const close = html.indexOf('</script>', at);
    const held = `${html.slice(0, open)}window.runReveal = () => {${html.slice(open, close)}};${html.slice(close)}`;
    await route.fulfill({ response, body: held });
  });
  await page.goto(page_);

  // Painted, the reveal script not run yet: every Section after the first is
  // already hidden, so none is ever seen and then hidden.
  const before = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('main > :not(:first-child)')].map((s) => ({
      marked: 'reveal' in s.dataset,
      opacity: getComputedStyle(s).opacity,
    })),
  );
  expect(before.length).toBeGreaterThan(1);
  for (const s of before) expect(s).toEqual({ marked: false, opacity: '0' });

  await page.evaluate(() => (window as unknown as { runReveal: () => void }).runReveal());

  // Marking them starts no transition: a Section not in view has nothing
  // running, so none slides towards hidden.
  const moving = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('[data-reveal]:not([data-in-view])')].filter(
      (s) => s.getAnimations().length > 0,
    ).length,
  );
  expect(moving).toBe(0);

  // Scrolled to the end, each Section is shown and stays shown.
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  const sections = page.locator('main > [data-reveal]');
  await expect(sections.last()).toHaveAttribute('data-in-view', '');
  await page.evaluate(() => scrollTo(0, 0));
  const count = await sections.count();
  for (let i = 0; i < count; i++) {
    const s = sections.nth(i);
    if ((await s.getAttribute('data-in-view')) === null) continue;
    await expect(s).toHaveCSS('opacity', '1');
  }
});
