import { test, expect, type Page } from '@playwright/test';

// Live's News listing at /insights/news/ (#472): live's 11 posts, newest
// first, 6 a page on 2 pages, and the homepage shortcut to it. The titles
// are live's, in live's order (text.mjs on /insights/news/ and
// /insights/news/?pages=2, 6 Dec 2026).
const NEWS = '/insights/news/';
const livePosts = [
  'Business resilience in Qatar',
  'Chesamel joins the Anthropic Claude Partner Network',
  'Chesamel and Systango Announce Strategic Partnership to Deliver Human-First Digital Transformation at Speed and Scale',
  'Embracing the Cloud Revolution: Insights from Saudi Arabia’s Latest Cloud Region Launch',
  'Qatar at the Forefront: Shaping the Energy Transition',
  'Qatar: The Dawning Oasis of Global Innovation',
  'Announcement: CGI x Chesamel Partner to enhance ESG and CSR',
  'LGBTQIA2+ Industry Leaders Who Have Paved the Way for an Inclusive Future',
  'Mental Health In The Workplace',
  'Closing The STEAM Skills Gap In The Workplace',
  'Augmented Reality | Bridging Imagination With The Everyday',
];

const allTitles = (page: Page) => page.getByRole('main').locator('[data-component="blog-post-card"] h2');
const shownTitles = (page: Page) => page.getByRole('main').locator('[data-component="blog-post-card"]:visible h2');
const pager = (page: Page) => page.getByRole('navigation', { name: 'News pages', exact: true });

test.describe('News listing at /insights/news/', () => {
  test('lists live’s 11 posts in live’s order, six on page 1', async ({ page }) => {
    await page.goto(NEWS);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('News');
    await expect(allTitles(page)).toHaveText(livePosts);
    await expect(shownTitles(page)).toHaveText(livePosts.slice(0, 6));
    await expect(page.getByRole('status')).toHaveText('11 Blog Posts');
  });

  test('pages as live: page 2 holds the last five', async ({ page }) => {
    await page.goto(NEWS);
    await expect(pager(page).getByRole('link', { name: /^Page \d+$/ })).toHaveText(['1', '2']);
    await pager(page).getByRole('link', { name: 'Next page' }).click();
    await expect(page).toHaveURL(`${NEWS}page/2/`);
    await expect(shownTitles(page)).toHaveText(livePosts.slice(6));
    await expect(pager(page).getByRole('link', { name: 'Page 2' })).toHaveAttribute('aria-current', 'page');
  });

  test('live’s ?pages=2 address opens page 2', async ({ page }) => {
    await page.goto(`${NEWS}?pages=2`);
    await expect(page).toHaveURL(`${NEWS}page/2/`);
  });

  test('the homepage’s Latest Insights shortcuts are live’s, News linking here', async ({ page }) => {
    await page.goto('/');
    const band = page.getByRole('region', { name: 'Latest Insights' });
    const shortcuts = band.getByRole('list').first().getByRole('link');
    await expect(shortcuts).toHaveText(['Blog', 'Podcasts', 'Reports', 'Webinar', 'News', /^All Insights/]);
    await expect(band.getByRole('link', { name: 'News', exact: true })).toHaveAttribute('href', NEWS);
    await expect(band.getByRole('link', { name: 'Blog', exact: true })).toHaveAttribute('href', '/insights/blog/');
  });
});
