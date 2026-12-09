// An Industry's light hero as live's (#1143, from #1070's `colours.mjs
// /industries/finance/`): its title is black (live's h1 0,0,0 on 245,245,245,
// our `role-title`, the open role's black title) and its brandmark rings are
// solid Indigo at full strength (live's 115,66,255, opacity 1, our
// `rings-on-role`), not Contact's faint Indigo. Contact's hero keeps its own.
import { test, expect, type Page } from '@playwright/test';

test.use({ reducedMotion: 'reduce' });

const hero = '[data-component="page-hero"]';

// The colour a text-* class gives, read beside the hero's title so the same
// palette applies.
const probe = (page: Page, cls: string) =>
  page.locator(`${hero} h1`).evaluate((el, c) => {
    const p = document.createElement('span');
    p.className = c;
    el.parentElement!.append(p);
    const value = getComputedStyle(p).color;
    p.remove();
    return value;
  }, cls);

// The rings' drawn colour and their opacity, up to the hero.
const rings = (page: Page) =>
  page.locator(`${hero} [data-component="brandmark-rings"]`).evaluate((svg) => {
    let opacity = 1;
    for (let n: Element | null = svg; n && !n.matches('[data-component="page-hero"]'); n = n.parentElement) opacity *= Number(getComputedStyle(n).opacity);
    return { stroke: getComputedStyle(svg.querySelector('path')!).stroke, opacity };
  });

for (const slug of ['finance', 'energy', 'healthcare', 'hospitality', 'technology']) {
  const path = `/industries/${slug}/`;

  test(`the hero's title is black on ${path}`, async ({ page }) => {
    await page.goto(path);
    const title = page.locator(`${hero} h1`);
    const black = await probe(page, 'text-role-title');
    await expect(title).toHaveCSS('color', black);
  });

  test(`the hero's rings are solid Indigo on ${path}`, async ({ page }) => {
    await page.goto(path);
    const { stroke, opacity } = await rings(page);
    expect(stroke).toBe(await probe(page, 'text-rings-on-role'));
    expect(opacity).toBe(1);
  });
}

test("Contact's hero keeps its own title and faint rings", async ({ page }) => {
  await page.goto('/contact/');
  await expect(page.locator(`${hero} h1`)).toHaveCSS('color', await probe(page, 'text-heading'));
  const { stroke } = await rings(page);
  expect(stroke).toBe(await probe(page, 'text-rings-on-light'));
});
