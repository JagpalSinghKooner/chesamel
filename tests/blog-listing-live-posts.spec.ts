import { test, expect, type Page } from '@playwright/test';

// The Blog listing at /insights/blog/ lists the posts live's does (#336).
// Live's lists 191 ("Query Found: 191 results"); ours lists 190, live's less
// the duplicate removed on #54. Live leaves out 8 of the 11 former `news`
// posts, which only its News listing (/insights/news/) shows, and lists the
// other 3. So pages 1 to 12 show live's same posts; from page 13, where live
// lists the duplicate, ours is one card behind. Live's pages are from
// `text.mjs --base=https://chesamel.com "/insights/blog/?pages=N"`, 6 Dec 2026:
// its page 17 starts with "Programmatic Marketing: What can it do for my business?".
const BLOG = '/insights/blog/';

const livePage12 = [
  'The Digital Evolution: How Not To Fall Behind',
  'Operational Transformation: The Backbone of Digital Success',
  'The Changing Role of the CMO: Steering Through Modern Marketing Challenges',
  'AI in Marketing: Beyond the Hype and What’s Next',
  'Google Cloud Next ‘24: The Exciting Future of AI in Las Vegas',
  'Women in Business: A Journey Towards Equity and Empowerment',
];
const livePage13 = [
  'Is Marketing Leadership Shifting From Growth-Oriented to Brand-Centric?',
  'A Marketer’s Guide To Cloud Security & Compliance in 2024',
  'Employee Engagement: Igniting a Productive Workforce in the Current Workplace',
  'Consumer-Driven Sustainability: How Marketing Can Lead the Change',
  'Consumer-Driven Sustainability: How Marketing Can Lead the Change',
  'Embracing Sustainability: The Intersection of Nature, Finance, and Innovation',
];

const leftOut = [
  'Business resilience in Qatar',
  'Chesamel joins the Anthropic Claude Partner Network',
  'Chesamel and Systango Announce Strategic Partnership to Deliver Human-First Digital Transformation at Speed and Scale',
  'Embracing the Cloud Revolution: Insights from Saudi Arabia’s Latest Cloud Region Launch',
  'Qatar at the Forefront: Shaping the Energy Transition',
  'Qatar: The Dawning Oasis of Global Innovation',
  'Announcement: CGI x Chesamel Partner to enhance ESG and CSR',
  'LGBTQIA2+ Industry Leaders Who Have Paved the Way for an Inclusive Future',
];
const listed = [
  'Mental Health In The Workplace',
  'Closing The STEAM Skills Gap In The Workplace',
  'Augmented Reality | Bridging Imagination With The Everyday',
];

const allTitles = (page: Page) => page.getByRole('main').locator('[data-component="blog-post-card"] h2');
const shownTitles = (page: Page) => page.getByRole('main').locator('[data-component="blog-post-card"]:visible h2');

test.describe('Blog listing matches live’s posts', () => {
  test('leaves out the 8 news-only posts and keeps the 3 live lists', async ({ page }) => {
    await page.goto(BLOG);
    await expect(page.getByRole('status')).toHaveText('190 Blog Posts');
    const titles = (await allTitles(page).allTextContents()).map((t) => t.trim());
    expect(titles).toHaveLength(190);
    for (const title of leftOut) expect(titles, title).not.toContain(title);
    for (const title of listed) expect(titles, title).toContain(title);
  });

  test('page 12 shows live’s page 12, card for card', async ({ page }) => {
    await page.goto(`${BLOG}page/12/`);
    await expect(shownTitles(page)).toHaveText(livePage12);
  });

  test('from page 13 on, one card behind live’s for the duplicate #54 removed', async ({ page }) => {
    // Live's page 13 shows "Consumer-Driven Sustainability…" twice; ours once.
    await page.goto(`${BLOG}page/13/`);
    await expect(shownTitles(page)).toHaveText([...livePage13.slice(0, 4), ...livePage13.slice(5), 'Creating Campaigns That Last: A Comprehensive Four-Step Strategy for 2024']);
    // Live's first card on page 17 is our last on page 16.
    await page.goto(`${BLOG}page/16/`);
    await expect(shownTitles(page).last()).toHaveText('Programmatic Marketing: What can it do for my business?');
  });
});
