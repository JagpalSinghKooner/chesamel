import { expect, test, type Page } from '@playwright/test';

// #779: the closing call to action's lime line as live's, read on
// chesamel.com with `node scripts/measure-live/motion.mjs --select=h2
// "--text=.seoworks-call-to-action p" /careers/ / /industries/
// /who-we-are/network/`, 7 Dec 2026: a fixed "/" (`::before`) before the
// words, and a cover in the band's rgb(20 31 38) (`::after`) over the words
// that shrinks towards their end over 1200ms `ease` once the line is in view,
// uncovering them left to right. What We Do's grey band has neither.
// "Let’s Chat" has live's curly apostrophe and its ↗ is live's Lime.

const line = (page: Page) =>
  page.evaluate(() => {
    const p = document.querySelector('[data-component="cta"] [data-cta-line]') as HTMLElement | null;
    if (!p) return null;
    const slash = p.firstElementChild as HTMLElement;
    const cover = p.querySelector('[data-cta-line-cover]') as HTMLElement;
    const band = p.closest('[data-component="cta"]') as HTMLElement;
    const c = getComputedStyle(cover);
    const s = slash.getBoundingClientRect();
    const t = p.getBoundingClientRect();
    return {
      text: (p.textContent ?? '').trim(),
      slash: slash.textContent,
      slashHidden: slash.getAttribute('aria-hidden'),
      slashColour: getComputedStyle(slash).color,
      textColour: getComputedStyle(p).color,
      // The "/" starts the line, the words beside it.
      slashFirst: Math.abs(s.left - t.left) <= 1 && Math.abs(s.top - t.top) <= 2,
      coverHidden: cover.getAttribute('aria-hidden'),
      display: c.display,
      scale: c.scale,
      fill: c.backgroundColor,
      bandFill: getComputedStyle(band).backgroundColor,
      duration: c.transitionDuration,
      easing: c.transitionTimingFunction,
      inView: p.hasAttribute('data-in-view'),
    };
  });

test.describe('with motion', () => {
  test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference' });

  test('/careers/ uncovers the words over 1200ms ease once in view', async ({ page }) => {
    await page.goto('/careers/');
    const before = await line(page);
    expect(before, 'no lime line').not.toBeNull();
    expect(before!.text).toBe('/Connect with us.');
    expect(before!.slash).toBe('/');
    expect(before!.slashHidden).toBe('true');
    expect(before!.slashColour).toBe(before!.textColour);
    expect(before!.slashFirst).toBe(true);
    expect(before!.coverHidden).toBe('true');
    expect(before!.inView).toBe(false);
    // Covered, in the band's own colour, until it comes into view.
    expect(before!.display).not.toBe('none');
    expect(['none', '1']).toContain(before!.scale);
    expect(before!.fill).toBe(before!.bandFill);
    expect(before!.duration).toBe('1.2s');
    expect(before!.easing).toBe('ease');

    await page.locator('[data-cta-line]').scrollIntoViewIfNeeded();
    await expect(page.locator('[data-cta-line]')).toHaveAttribute('data-in-view', '');
    await expect.poll(async () => (await line(page))!.scale, { timeout: 5000 }).toBe('0 1');
  });

  test('/what-we-do/ grey band has no line', async ({ page }) => {
    await page.goto('/what-we-do/');
    expect(await page.locator('[data-component="cta"] [data-cta-line]').count()).toBe(0);
  });

  test('/insights/podcasts/ band has no line, as live', async ({ page }) => {
    await page.goto('/insights/podcasts/');
    expect(await page.locator('[data-component="cta"] [data-cta-line]').count()).toBe(0);
  });
});

test.describe('for visitors who ask for less motion', () => {
  test.use({ viewport: { width: 390, height: 900 }, reducedMotion: 'reduce' });
  test('the words show at once', async ({ page }) => {
    await page.goto('/careers/');
    expect((await line(page))!.display).toBe('none');
  });
});

test.describe('without JavaScript', () => {
  test.use({ viewport: { width: 390, height: 900 }, javaScriptEnabled: false });
  test('the words show at once', async ({ page }) => {
    await page.goto('/careers/');
    expect((await line(page))!.display).toBe('none');
  });
});

test.describe('"Let’s Chat"', () => {
  test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  for (const path of ['/careers/', '/what-we-do/', '/industries/']) {
    test(`${path} reads "Let’s Chat" with a Lime arrow`, async ({ page }) => {
      await page.goto(path);
      const m = await page.evaluate(() => {
        const band = document.querySelector('[data-component="cta"]');
        const link = [...(band?.querySelectorAll('a') ?? [])].find((a) => /Let.s Chat/.test(a.textContent ?? ''));
        const arrow = link?.querySelector('[aria-hidden="true"]');
        if (!link || !arrow) return null;
        return { label: (link.textContent ?? '').replace(/[↗\s]+/g, ' ').trim(), arrow: getComputedStyle(arrow).color };
      });
      expect(m, 'no "Let’s Chat" in the call to action').not.toBeNull();
      expect(m!.label).toBe('Let’s Chat');
      expect(m!.arrow).toBe('rgb(194, 240, 15)');
    });
  }
});
