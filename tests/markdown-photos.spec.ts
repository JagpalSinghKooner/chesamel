import { test, expect } from '@playwright/test';
import { isUploadPath, uploadPath } from '../src/lib/markdown-photos.ts';

// #888: a photo in a Markdown body is served through astro:assets as resized
// WebPs with srcset and sizes, as servePhoto() serves Components' photos since
// #220. The image, its alt text and its place in the body stay as they were.

const BODY_PHOTOS = [
  {
    path: '/case-studies/business-intelligence-in-finance/',
    body: '[data-case-study-body]',
    file: 'Business-Intelligence-in-Finance-1-1024x576',
    alt: '',
  },
  {
    path: '/creating-campaigns-that-last-a-comprehensive-four-step-strategy-for-2024/',
    body: '[data-blog-body]',
    file: 'Creating-Campaigns-That-Last_-A-Comprehensive-Four-Step-Strategy-for-2024-1024x576-1',
    alt: 'Blogs Banners Creating Campaigns That Last: A Comprehensive Four Step Strategy for 2024',
  },
];

for (const photo of BODY_PHOTOS) {
  test(`${photo.path} serves its body photo as resized WebPs`, async ({ page }) => {
    await page.goto(photo.path);
    const img = page.locator(`${photo.body} img[src*="${photo.file}"]`);
    await expect(img).toHaveCount(1);
    await expect(img).toHaveAttribute('alt', photo.alt);
    await expect(img).toHaveAttribute('src', new RegExp(`^/_astro/${photo.file}\\.[^/]+\\.webp$`));
    await expect(img).toHaveAttribute('sizes', /.+/);
    const srcset = (await img.getAttribute('srcset')) ?? '';
    const candidates = srcset.split(',').map((c) => c.trim());
    expect(candidates.length).toBeGreaterThan(1);
    for (const candidate of candidates) expect(candidate).toMatch(new RegExp(`^/_astro/${photo.file}\\.[^/ ]+\\.webp \\d+w$`));
    // The browser loaded a WebP for it, not the upload.
    await img.scrollIntoViewIfNeeded();
    await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
    expect(await img.evaluate((el: HTMLImageElement) => new URL(el.currentSrc).pathname)).toMatch(/^\/_astro\/.+\.webp$/);
  });
}

test('the old upload address still answers', async ({ request }) => {
  const response = await request.get('/wp-content/uploads/2024/11/Business-Intelligence-in-Finance-1-1024x576.png');
  expect(response.status()).toBe(200);
});

test.describe('the Markdown step', () => {
  const from = `${process.cwd()}/src/content/case-studies/business-intelligence-in-finance.md`;
  const there = () => true;

  test('points a raster upload at its file, relative to the Markdown file', () => {
    expect(uploadPath('/wp-content/uploads/2024/11/a.png', from, there)).toBe('../../../public/wp-content/uploads/2024/11/a.png');
    expect(uploadPath('/wp-content/uploads/2024/11/b.JPG', from, there)).toBe('../../../public/wp-content/uploads/2024/11/b.JPG');
    expect(uploadPath('/wp-content/uploads/2024/11/c.webp', from, there)).toBe('../../../public/wp-content/uploads/2024/11/c.webp');
    expect(uploadPath('/wp-content/uploads/2024/11/with%20space.png', from, there)).toBe('../../../public/wp-content/uploads/2024/11/with%20space.png');
  });

  test('leaves anything else as it was', () => {
    expect(uploadPath('/wp-content/uploads/2024/11/anim.gif', from, there)).toBeUndefined();
    expect(uploadPath('/wp-content/uploads/2024/11/logo.svg', from, there)).toBeUndefined();
    expect(uploadPath('https://lh4.googleusercontent.com/abc', from, there)).toBeUndefined();
    expect(uploadPath('/images/elsewhere.png', from, there)).toBeUndefined();
    expect(uploadPath('/wp-content/uploads/2024/11/missing.png', from, () => false)).toBeUndefined();
  });

  test('knows the addresses it rewrote', () => {
    expect(isUploadPath('../../../public/wp-content/uploads/2024/11/a.png')).toBe(true);
    expect(isUploadPath('/wp-content/uploads/2024/11/a.png')).toBe(false);
    expect(isUploadPath('./photo.png')).toBe(false);
  });
});
