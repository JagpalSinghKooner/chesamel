// Insight detail pages at live parity (#44): the light hero and its meta row,
// the side column, the share bar, the "Back to …" and "Let's talk" buttons,
// "Our Related Blog Posts", and the Podcast listing's bands.
import { readdirSync, readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';

const main = (page: Page) => page.getByRole('main');

// Every Blog Post but the former news posts, newest first, as
// `latestBlogPosts` reads them (live leaves news out of its related band).
const posts = readdirSync(new URL('../src/content/blog/', import.meta.url), { recursive: true })
  .filter((f): f is string => typeof f === 'string' && f.endsWith('.md') && !f.startsWith('news/'))
  .map((f) => {
    const text = readFileSync(new URL(`../src/content/blog/${f}`, import.meta.url), 'utf8');
    return { id: f.replace(/\.md$/, ''), title: JSON.parse(text.match(/^title: (.*)$/m)![1]), date: Date.parse(JSON.parse(text.match(/^date: (.*)$/m)![1])) };
  })
  .sort((a, b) => b.date - a.date || a.id.localeCompare(b.id));
const related = (page: Page) => page.locator('[data-component="related-blog-posts"]');

const detailPages = [
  { address: '/flex-index-flexible-workforce-planning/', share: 'Share Post', back: ['Back to Blog Posts', '/insights/blog/'] },
  { address: '/news/qatar-the-dawning-oasis-of-global-innovation/', share: 'Share News Post', back: ['Back to Blog Posts', '/insights/blog/'] },
  { address: '/case-studies/business-intelligence-in-finance/', share: 'Share Case Study', back: ['Back to Case Studies', '/insights/our-work/'] },
  { address: '/podcasts/stress-awareness-at-work/', share: 'Share Podcast', back: ['Back to Podcasts', '/insights/podcasts/'] },
  { address: '/webinars/what-does-cop27-mean-for-your-business/', share: 'Share Webinar', back: ['Back to Webinars', '/insights/webinars/'] },
] as const;

for (const { address, share, back } of detailPages) {
  test(`${address} has the share bar, "${back[0]}" and "Let’s talk"`, async ({ page }) => {
    await page.goto(address);
    const bar = page.getByRole('complementary', { name: share });
    const url = encodeURIComponent(`https://chesamel.com${address}`);
    await expect(bar.getByRole('button', { name: 'Copy link' })).toBeVisible();
    await expect(bar.getByRole('link', { name: 'Share on Facebook' })).toHaveAttribute('href', `https://www.facebook.com/sharer/sharer.php?u=${url}`);
    await expect(bar.getByRole('link', { name: 'Share on X' })).toHaveAttribute('href', new RegExp(`^https://x\\.com/share\\?url=${url.replace(/[.%]/g, '\\$&')}&text=`));
    await expect(bar.getByRole('link', { name: 'Share on LinkedIn' })).toHaveAttribute('href', new RegExp(`^https://www\\.linkedin\\.com/shareArticle\\?mini=true&url=${url.replace(/[.%]/g, '\\$&')}&title=`));
    await expect(bar.getByRole('link', { name: 'Share on Pinterest' })).toHaveAttribute('href', `https://www.pinterest.com/pin/create/button/?url=${url}`);
    for (const link of await bar.getByRole('link').all()) {
      await expect(link).toHaveAttribute('target', '_blank');
      await expect(link).toHaveAttribute('rel', 'noopener');
    }
    await expect(main(page).getByRole('link', { name: back[0] })).toHaveAttribute('href', back[1]);
    await expect(main(page).getByRole('link', { name: 'Let’s talk' })).toHaveAttribute('href', '/contact/');
  });
}

test('copy link puts the address on the clipboard and says so', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/flex-index-flexible-workforce-planning/');
  const bar = page.getByRole('complementary', { name: 'Share Post' });
  await bar.getByRole('button', { name: 'Copy link' }).click();
  await expect(bar.getByRole('status')).toHaveText('Link copied');
  // A second click clears the message, then says it again, so it is announced again.
  await bar.getByRole('button', { name: 'Copy link' }).click();
  await expect(bar.getByRole('status')).toHaveText('Link copied');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('https://chesamel.com/flex-index-flexible-workforce-planning/');
});

test('Reports have no share bar or back buttons', async ({ page }) => {
  await page.goto('/reports/agile-marketing/');
  await expect(page.locator('[data-component="share-bar"]')).toHaveCount(0);
  await expect(main(page).getByRole('link', { name: /^Back to/ })).toHaveCount(0);
});

test('the hero shows the date, with the reading time on Blog Posts only', async ({ page }) => {
  await page.goto('/flex-index-flexible-workforce-planning/');
  const meta = page.locator('[data-component="insight-hero"] [data-meta]');
  await expect(meta.locator('time')).toHaveText('October 1, 2026');
  await expect(meta).toContainText(/\d+ min read/);

  for (const address of ['/webinars/what-does-cop27-mean-for-your-business/', '/podcasts/stress-awareness-at-work/']) {
    await page.goto(address);
    await expect(page.locator('[data-component="insight-hero"] [data-meta] time')).toHaveCount(1);
    await expect(page.locator('[data-component="insight-hero"]')).not.toContainText('min read');
  }
  // Reports show the date only, as #44 settled (live shows none: question 10 on #44).
  await page.goto('/reports/agile-marketing/');
  await expect(page.locator('[data-component="insight-hero"] [data-meta] time')).toHaveCount(1);
  await expect(page.locator('[data-component="insight-hero"]')).not.toContainText('min read');
});

test('detail pages have a side column of labels beside the body from 1024px', async ({ page }) => {
  await page.goto('/flex-index-flexible-workforce-planning/');
  const columns = page.locator('[data-component="sidebar-columns"]');
  const side = await columns.locator('[data-sidebar]').boundingBox();
  const body = await page.locator('[data-blog-body]').boundingBox();
  expect(side!.x + side!.width).toBeLessThanOrEqual(body!.x);
  await expect(columns.getByRole('complementary', { name: 'Blog Post details' }).getByRole('region', { name: 'services provided' }).getByRole('link', { name: /Hybrid Workforce/ })).toHaveAttribute('href', '/services/hybrid-workforce/');
});

test('"Our Related Blog Posts" shows the 3 newest Blog Posts, never the page’s own', async ({ page }) => {
  const others = (id: string) => posts.filter((p) => p.id !== id).slice(0, 3).map((p) => p.title);

  await page.goto('/webinars/what-does-cop27-mean-for-your-business/');
  await expect(related(page).getByRole('heading', { level: 2 })).toHaveText('Our Related Blog Posts');
  await expect(related(page)).toContainText('/ why not read more');
  await expect(related(page).getByRole('link', { name: 'View All Blog Posts' })).toHaveAttribute('href', '/insights/blog/');
  await expect(related(page).getByRole('heading', { level: 3 })).toHaveText(others(''));

  const newest = posts[0];
  await page.goto(`/${newest.id}/`);
  await expect(related(page).getByRole('heading', { level: 3 })).toHaveText(others(newest.id));
});

test('related Blog Posts show 1, 2 and 3 at a time as the screen widens', async ({ page }) => {
  for (const [width, perView] of [
    [390, 1],
    [800, 2],
    [1440, 3],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/reports/agile-marketing/');
    const row = await related(page).locator('[data-slider]').boundingBox();
    const slide = await related(page).locator('[data-slide]').first().boundingBox();
    expect(Math.round(row!.width / slide!.width), `${width}px`).toBe(perView);
  }
});

test('no detail page scrolls sideways on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  for (const { address } of detailPages) {
    await page.goto(address, { waitUntil: 'domcontentloaded' });
    expect(await page.evaluate(() => document.documentElement.scrollWidth), address).toBeLessThanOrEqual(390);
  }
});

test.describe('Podcast listing', () => {
  test('the listen band shows "Listen now" and the four platforms, each linking to the show where we have its address (#44 answer 8)', async ({ page }) => {
    await page.goto('/insights/podcasts/');
    const band = page.getByRole('region', { name: 'Listen to Chesamel Unplugged' });
    await expect(band.getByRole('link', { name: 'Listen now' })).toHaveAttribute('href', 'https://open.spotify.com/show/3vQMN7K3w5z6T23vDhipjt');
    const tiles = band.locator('[data-component="platform-links"]');
    await expect(tiles.locator('li')).toHaveCount(4);
    await expect(tiles.getByRole('link', { name: 'Spotify' })).toHaveAttribute('href', 'https://open.spotify.com/show/3vQMN7K3w5z6T23vDhipjt');
    await expect(tiles.getByRole('link', { name: 'Amazon Music' })).toHaveAttribute('href', 'https://music.amazon.com/podcasts/4f3b0322-4810-42fc-9c79-5768d504e512');
    await expect(tiles.getByRole('link', { name: 'Podcast Addict' })).toHaveAttribute('href', 'https://podcastaddict.com/podcast/4416027');
    // No Podchaser show address yet: a tile, not a link.
    await expect(tiles.getByRole('link', { name: 'Podchaser' })).toHaveCount(0);
    await expect(tiles.getByRole('img', { name: 'Podchaser' })).toBeVisible();
  });

  test('each episode has a play button, its date as live shows it, and "Read more"', async ({ page }) => {
    await page.goto('/insights/podcasts/');
    const episode = page.locator('[data-component="podcast-card"]').first();
    await expect(episode.getByRole('link', { name: /^Play .* on Spotify \(opens in a new tab\)$/ })).toHaveAttribute('href', /open\.spotify\.com\/episode\//);
    await expect(episode.locator('time')).toHaveText('Feb 25');
    await expect(episode.locator('time')).toHaveAttribute('datetime', '2025-02-25');
    const more = episode.locator('summary');
    await expect(more).toHaveText(/Read more/);
    await more.focus();
    await page.keyboard.press('Enter');
    await expect(episode.locator('details')).toHaveAttribute('open', '');
    await expect(more).toHaveText(/Read less/);
  });
});

test('an open role has live’s hero, a side column with the job and the Apply button, and related posts (#44 answer 3)', async ({ page }) => {
  await page.goto('/careers/account-director/');
  const hero = page.locator('[data-component="insight-hero"]');
  await expect(hero.getByRole('heading', { level: 1 })).toHaveText('Account Director');
  await expect(hero.locator('[data-meta] li li')).toHaveText(['Hybrid', 'Full-Time']);
  await expect(hero.locator('[data-meta]')).toContainText('London, UK');
  await expect(hero.locator('[data-meta] time')).toHaveText('19th Oct 2026');
  await expect(hero.locator('[data-rings="role"]')).toBeVisible();
  const side = page.getByRole('complementary', { name: 'About the role' });
  await expect(side.getByRole('region', { name: 'about the job' })).toContainText('We are looking for an experienced');
  await expect(side.getByRole('link', { name: 'Apply for this role' })).toHaveAttribute('href', /linkedin\.com\/jobs/);
  await expect(page.locator('[data-component="share-bar"]')).toHaveCount(0);
  await expect(related(page).getByRole('heading', { level: 3 })).toHaveCount(3);
});

test('the dark client-logo strip sits above each related band', async ({ page }) => {
  for (const address of ['/flex-index-flexible-workforce-planning/', '/case-studies/business-intelligence-in-finance/', '/careers/account-director/']) {
    await page.goto(address);
    const strip = page.locator('[data-component="client-logos"]');
    await expect(strip, address).toHaveAttribute('data-tone', 'dark');
    const next = await strip.evaluate((s) => s.nextElementSibling?.getAttribute('data-component'));
    expect(['related-blog-posts', 'case-study-slider']).toContain(next);
  }
});

// No hero text sits on the rings (grey on a ring colour fails AA, and axe
// can't see it): from phones to wide screens, each line of text in the hero keeps clear
// of the rings' box (#44 review).
test('no Insight or open-role hero text sits on the rings', async ({ page }) => {
  const addresses = [
    '/flex-index-flexible-workforce-planning/',
    '/the-science-of-social/',
    '/news/qatar-the-dawning-oasis-of-global-innovation/',
    '/case-studies/business-intelligence-in-finance/',
    '/reports/agile-marketing/',
    '/careers/account-director/',
    '/careers/client-services-social-media-programme-manager/',
  ];
  for (const width of [390, 1024, 1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    for (const address of addresses) {
      await page.goto(address);
      const overlaps = await page.locator('[data-component="insight-hero"]').evaluate((hero) => {
        const rings = hero.querySelector('[data-component="brandmark-rings"]')!.getBoundingClientRect();
        const walker = document.createTreeWalker(hero.querySelector('[data-hero-text]')!, NodeFilter.SHOW_TEXT);
        const found: string[] = [];
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (!node.textContent?.trim()) continue;
          const range = document.createRange();
          range.selectNodeContents(node);
          for (const r of range.getClientRects()) {
            if (r.right > rings.left && r.left < rings.right && r.bottom > rings.top && r.top < rings.bottom) found.push(node.textContent.trim());
          }
        }
        return found;
      });
      expect(overlaps, `${address} at ${width}px`).toEqual([]);
    }
  }
});
