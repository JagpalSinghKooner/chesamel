// The client-logo marquee's row is keyboard-reachable before its script runs
// (#163, R2, WCAG 2.1.1). The markup gives the scrolling row a tab stop; once
// the script runs it keeps it for a still row that overflows with nothing
// focusable inside, and removes it from a moving row.
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { contentFiles } from '../src/lib/content-addresses';

const post = [...contentFiles('blog').keys()][0];
const row = '[data-component="client-logos"] [data-marquee-viewport]';

const overflows = (page: Page) => page.locator(row).evaluate((v) => v.scrollWidth > v.clientWidth);

// The strip sits low on a Blog Post and its logos load lazily: bring it into
// view and wait for the logos in view to load. Those alone overflow the row
// (logos further along load only once scrolled to).
async function showLogos(page: Page) {
  const viewport = page.locator(row);
  await viewport.scrollIntoViewIfNeeded();
  await expect.poll(() => overflows(page)).toBe(true);
  return viewport;
}

test.describe('with the marquee script blocked', () => {
  for (const width of [1440, 390]) {
    test(`a Blog Post's logo row has a tab stop and passes axe at ${width}px`, async ({ page }) => {
      let blocked = 0;
      await page.route('**/_astro/marquee.astro_astro_type_script_*', (route) => {
        blocked++;
        return route.abort();
      });
      await page.setViewportSize({ width, height: 900 });
      await page.goto(post);
      const viewport = await showLogos(page);
      expect(blocked).toBeGreaterThan(0);
      await expect(viewport).not.toHaveAttribute('data-active', '');
      await expect(viewport).toHaveAttribute('tabindex', '0');

      const results = await new AxeBuilder({ page }).include(row).withRules(['scrollable-region-focusable']).analyze();
      expect(results.violations).toEqual([]);
    });
  }
});

test.describe('with the marquee script running', () => {
  test('a moving row has no tab stop', async ({ page }) => {
    await page.goto(post);
    const viewport = await showLogos(page);
    await expect(viewport).toHaveAttribute('data-active', '');
    await expect(viewport).not.toHaveAttribute('tabindex');
  });

  test('a still row keeps its tab stop only while it overflows', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 390, height: 900 });
    await page.goto(post);
    const viewport = await showLogos(page);
    await expect(viewport).not.toHaveAttribute('data-active', '');
    await expect(viewport).toHaveAttribute('tabindex', '0');

    // Wide enough to fit every logo (ten of at most 160px, 80px apart): the
    // script drops the tab stop.
    await viewport.evaluate((v) => {
      v.style.flex = 'none';
      v.style.width = '6000px';
    });
    await expect.poll(() => overflows(page)).toBe(false);
    await expect(viewport).not.toHaveAttribute('tabindex');
  });
});
