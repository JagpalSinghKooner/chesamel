import { test, expect } from '@playwright/test';

// Ticket 366 (content parity, part of #72), as live chesamel.com measured on
// 6 Dec 2026:
//   - the "+ Join us" strip shows live's people, in live's order, and
//     hovering a photo shows its name and "/ role" in white over an Indigo
//     frame (`motion.mjs --select=".swiper-slide" --shots /who-we-are/network/`);
//   - the homepage's first Latest Insights shortcut is "Blog";
//   - every Office card on Contact shows a 46px arrow box, and only Qatar's
//     card is a link, to the Qatar page.

test.use({ reducedMotion: 'reduce' });

for (const [path, people] of [
  ['/who-we-are/', ['Olivia Bennett', 'Izaac Nicholas Chong']],
  ['/who-we-are/network/', ['Christina Germino', 'Olivia Bennett', 'Izaac Nicholas Chong']],
] as const) {
  test(`${path} Join us strip shows live's people, named on hover`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(path);
    const strip = page.locator('[data-component="section-join-us"]');
    // The first copy of the strip; the second, for the loop, is hidden.
    const names = strip.locator('[data-join-us-caption]:not([aria-hidden] *) h3');
    await expect(names).toHaveText([...people]);

    const photo = strip.locator('[data-join-us-photo]').first();
    const caption = photo.locator('[data-join-us-caption]');
    await photo.scrollIntoViewIfNeeded();
    await expect(caption).toHaveCSS('opacity', '0');
    await expect(photo).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');

    await photo.hover();
    await expect(caption).toHaveCSS('opacity', '1');
    await expect(photo).toHaveCSS('background-color', 'rgba(115, 66, 255, 0.6)');
    await expect(photo.locator('[data-component="brandmark-rings"]')).toHaveCSS('opacity', '1');
    // Live's name 18px/28px and role 14px/20px, both weight 500, white.
    await expect(caption.locator('h3')).toHaveCSS('font-size', '18px');
    await expect(caption.locator('h3')).toHaveCSS('line-height', '28px');
    await expect(caption.locator('h3')).toHaveCSS('color', 'rgb(255, 255, 255)');
    await expect(caption.locator('p')).toHaveCSS('font-size', '14px');
    await expect(caption.locator('p')).toHaveCSS('margin-top', '4px');
    await expect(caption.locator('p')).toHaveText(`/ ${people[0] === 'Christina Germino' ? 'Events Executive' : 'Deputy Editor'}`);
  });
}

test.describe('with motion', () => {
  test.use({ reducedMotion: 'no-preference' });
  test("the Join us caption fades over live's 300ms ease", async ({ page }) => {
    await page.goto('/who-we-are/');
    const caption = page.locator('[data-join-us-caption]').first();
    await expect(caption).toHaveCSS('transition-duration', '0.3s');
    await expect(caption).toHaveCSS('transition-timing-function', 'ease');
  });
});

test("the homepage's Latest Insights shortcuts start with Blog", async ({ page }) => {
  await page.goto('/');
  const band = page.locator('section, div').filter({ has: page.getByRole('heading', { name: 'Latest Insights', level: 2 }) }).last();
  const shortcuts = band.locator('ul').first().getByRole('link');
  await expect(shortcuts).toHaveText(['Blog', 'Podcasts', 'Reports', 'Webinar', 'News', /^All Insights/]);
  await expect(shortcuts.first()).toHaveAttribute('href', '/insights/blog/');
});

test('every Office card shows a 46px arrow box, and only Qatar links', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/contact/');
  const cards = page.locator('[data-component="office-card"]');
  await expect(cards).toHaveCount(4);
  for (const card of await cards.all()) {
    const box = card.locator('span[aria-hidden="true"]').filter({ has: page.locator('svg') }).first();
    await expect(box).toHaveCSS('width', '46px');
    await expect(box).toHaveCSS('height', '46px');
    // Live paints every card's pin Indigo and every arrow dark grey, Qatar's
    // included (`colours.mjs /contact/`: svg-stroke 115,66,255 and 61,69,77).
    await expect(box.locator('svg')).toHaveCSS('color', 'rgb(61, 69, 77)');
    await expect(card.locator('svg.lucide-map-pin')).toHaveCSS('color', 'rgb(115, 66, 255)');
    const country = await card.getAttribute('data-office');
    const links = card.getByRole('link').filter({ hasNotText: /^\+/ });
    if (country === 'Qatar') {
      await expect(links).toHaveCount(1);
      await expect(links.first()).toHaveAccessibleName('Qatar Office');
      await expect(links.first()).toHaveAttribute('href', '/ar/who-we-are/');
    } else {
      await expect(links).toHaveCount(0);
    }
  }
});
