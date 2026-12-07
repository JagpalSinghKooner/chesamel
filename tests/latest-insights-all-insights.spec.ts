import { test, expect, type Page } from '@playwright/test';

// The homepage's Latest Insights links as live's (#796), measured on live on
// 7 Dec 2026 with `motion.mjs --widths=1440 "--select=a[href*='/insights/']" /`
// (each shortcut: grey text and rgb(181 186 191) border, hovered white text on
// Indigo with an Indigo border; All Insights: the same grey and border,
// hovered white text on rgb(20 31 38); both over 0.3s ease-in-out),
// `measure.mjs --widths=390,900,1440 /` (the heading beside its links at
// every width) and `motion.mjs --widths=390 --click=…svg /` (on phones a
// square link to /insights/ at the heading's right). Our grey is the nearest
// that passes AA, rgb(108 113 120) (register, "Colours: contrast fallbacks").

const GREY = 'rgb(108, 113, 120)';
const WHITE = 'rgb(255, 255, 255)';
const INDIGO = 'rgb(115, 66, 255)';
const DARK = 'rgb(20, 31, 38)';

const band = (page: Page) => page.getByRole('region', { name: 'Latest Insights' });

const colours = (el: Element) => {
  const s = getComputedStyle(el);
  return { color: s.color, background: s.backgroundColor, border: s.borderTopColor, duration: s.transitionDuration, easing: s.transitionTimingFunction };
};

test.use({ reducedMotion: 'reduce' });

test('at 1440px All Insights is in the shortcuts’ grey and turns dark on hover', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const all = band(page).getByRole('link', { name: /^All Insights/ });
  await expect(all).toHaveAttribute('href', '/insights/');
  const rest = await all.evaluate(colours);
  expect(rest.color).toBe(GREY);
  expect(rest.border).toBe('rgb(181, 186, 191)');
  expect(rest.background).toBe('rgba(0, 0, 0, 0)');
  expect(rest.easing).toContain('ease-in-out');
  await all.hover();
  await expect.poll(() => all.evaluate(colours)).toMatchObject({ color: WHITE, background: DARK, border: DARK });
});

test('at 1440px each shortcut fills Indigo with white text on hover', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  for (const name of ['Blog', 'Podcasts', 'Reports', 'Webinar', 'News']) {
    const link = band(page).getByRole('link', { name, exact: true });
    expect((await link.evaluate(colours)).easing).toContain('ease-in-out');
    await link.hover();
    await expect.poll(() => link.evaluate(colours)).toMatchObject({ color: WHITE, background: INDIGO, border: INDIGO });
  }
});

for (const width of [900, 1440]) {
  test(`at ${width}px the heading sits beside the shortcuts, All Insights beside them`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    const [heading, blog, news, all] = await Promise.all([
      band(page).getByRole('heading', { name: 'Latest Insights' }).boundingBox(),
      band(page).getByRole('link', { name: 'Blog', exact: true }).boundingBox(),
      band(page).getByRole('link', { name: 'News', exact: true }).boundingBox(),
      band(page).getByRole('link', { name: /^All Insights/ }).boundingBox(),
    ]);
    expect(blog!.x).toBeGreaterThanOrEqual(heading!.x + heading!.width);
    expect(blog!.y).toBeLessThan(heading!.y + heading!.height);
    expect(all!.x).toBeGreaterThanOrEqual(Math.max(blog!.x + blog!.width, news!.x + news!.width));
    expect(all!.y).toBeLessThan(heading!.y + heading!.height);
  });
}

test('at 390px a square link to All Insights sits at the heading’s right', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const heading = await band(page).getByRole('heading', { name: 'Latest Insights' }).boundingBox();
  const icon = band(page).getByRole('link', { name: 'All Insights', exact: true });
  await expect(icon).toBeVisible();
  await expect(icon).toHaveAttribute('href', '/insights/');
  await expect(icon).toHaveText('All Insights↗');
  const box = (await icon.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(heading!.x + heading!.width);
  expect(box.y).toBeLessThan(heading!.y + heading!.height);
  expect(box.width).toBe(box.height);
  // Live's square is an svg <rect> stroked rgb(181 186 191) and its ↗ is
  // Indigo (`colours.mjs --widths=390 /`, `shots.mjs --widths=390 /`).
  await expect(icon).toHaveCSS('border-top-color', 'rgb(181, 186, 191)');
  await expect(icon.locator('[aria-hidden="true"]')).toHaveCSS('color', INDIGO);
  await expect(band(page).getByRole('link', { name: /^All Insights/ })).toHaveCount(1);
});
