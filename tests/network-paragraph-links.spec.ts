import { expect, test } from '@playwright/test';
import { linkParts } from '../src/components/lib/inline-links';

// #1033: Our Network links words inside two paragraphs, as live. `node
// scripts/measure-live/text.mjs /who-we-are/network/` on live, 9 Dec 2026,
// printed `link: "we deliver solutions" -> https://chesamel.com/what-we-do/`
// and `link: "Systango" -> https://www.systango.com/`. `motion.mjs
// --select="p a"` printed `textDecorationLine underline -> none` on hover for
// both, and `colours.mjs` printed the first in rgb(61,69,77) (live's heading
// grey) on the light band and the second in its paragraph's own grey.

test.describe('linkParts', () => {
  test('splits [words](href) out of a paragraph, keeping every other word', () => {
    expect(linkParts('By partnering, [we deliver solutions](/what-we-do/) that inspire.')).toEqual([
      { text: 'By partnering, ' },
      { text: 'we deliver solutions', href: '/what-we-do/' },
      { text: ' that inspire.' },
    ]);
  });

  test('leaves a paragraph with no link as one plain part', () => {
    expect(linkParts('No links [here] (or here).')).toEqual([{ text: 'No links [here] (or here).' }]);
  });
});

test.describe('/who-we-are/network/ links inside paragraphs', () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/who-we-are/network/');
  });

  test('"we deliver solutions" links to /what-we-do/, the paragraph unchanged', async ({ page }) => {
    const band = page.getByRole('region', { name: 'We have a wide array of Global Clients' });
    const paragraph = band.locator('p', { hasText: 'By partnering closely' });
    await expect(paragraph).toHaveText('By partnering closely with our clients, we deliver solutions that inspire them to grow and lead in their markets.');
    const link = paragraph.getByRole('link', { name: 'we deliver solutions', exact: true });
    await expect(link).toHaveAttribute('href', '/what-we-do/');
    await expect(link).not.toHaveAttribute('target', /.*/);
  });

  test('"Systango" in the dark band links to https://www.systango.com/, the paragraph unchanged', async ({ page }) => {
    const band = page.getByRole('region', { name: 'Digital Transformation Partnership' });
    const paragraph = band.locator('p', { hasText: 'Together with Systango' });
    await expect(paragraph).toHaveText(
      'Together with Systango, we deliver a unique integrated solution that combines technical excellence with the strategic clarity, enablement, and change management capabilities required to create lasting impact at scale for our clients.',
    );
    const link = paragraph.getByRole('link', { name: 'Systango', exact: true });
    await expect(link).toHaveAttribute('href', 'https://www.systango.com/');
    await expect(link).not.toHaveAttribute('target', /.*/);
  });

  test('on the light band the link takes the heading colour; on the dark band its paragraph colour', async ({ page }) => {
    const light = page.getByRole('region', { name: 'We have a wide array of Global Clients' });
    const lightLink = light.getByRole('link', { name: 'we deliver solutions' });
    const headingColour = await light.getByRole('heading').evaluate((el) => getComputedStyle(el).color);
    await expect(lightLink).toHaveCSS('color', headingColour);

    const dark = page.getByRole('region', { name: 'Digital Transformation Partnership' });
    const darkParagraph = dark.locator('p', { hasText: 'Together with Systango' });
    const paragraphColour = await darkParagraph.evaluate((el) => getComputedStyle(el).color);
    await expect(darkParagraph.getByRole('link', { name: 'Systango' })).toHaveCSS('color', paragraphColour);
  });

  for (const [band, name] of [
    ['We have a wide array of Global Clients', 'we deliver solutions'],
    ['Digital Transformation Partnership', 'Systango'],
  ]) {
    test(`"${name}" is underlined at rest, not on hover, and shows keyboard focus`, async ({ page }) => {
      const link = page.getByRole('region', { name: band }).locator('p').getByRole('link', { name, exact: true });
      await expect(link).toHaveCSS('text-decoration-line', 'underline');
      await link.hover();
      await expect(link).toHaveCSS('text-decoration-line', 'none');
      await page.mouse.move(0, 0);
      await link.focus();
      await page.keyboard.press('Tab');
      await page.keyboard.press('Shift+Tab');
      await expect(link).toBeFocused();
      await expect(link).toHaveCSS('outline-style', 'solid');
    });
  }
});
