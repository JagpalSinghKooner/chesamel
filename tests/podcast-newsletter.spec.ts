// #877: the podcast listing's "Stay in the know" band, live's own form
// (First Name, Last Name, Email; no phone, no consent) through the same
// newsletter band and Form component, placed before "Feature on our podcast".
import { test, expect, type Request } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { revealAll } from './reveal-all';
import { podcastForm, formMessages } from '../src/data/forms';

const WCAG_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const form = (page: import('@playwright/test').Page) => page.locator('#podcast-newsletter-form');

test('live’s form: First Name, Last Name, Email, Subscribe Now, its HubSpot id and no consent', () => {
  expect(podcastForm.hubspotFormId).toBe('9ecb67e4-0c1d-4f7d-8f0c-133f5fdea9ec');
  expect(podcastForm.fields.map((f) => [f.name, f.label, f.placeholder, f.required])).toEqual([
    ['firstname', 'First Name', 'First Name', false],
    ['lastname', 'Last Name', 'Last Name', false],
    ['email', 'Email', 'Email Address', true],
  ]);
  expect(podcastForm.submitLabel).toBe('Subscribe Now');
  expect(podcastForm.consent).toBeUndefined();
});

for (const path of ['/insights/podcasts/', '/insights/podcasts/page/2/']) {
  test(`${path} shows "Stay in the know" with live's eyebrow, before "Feature on our podcast"`, async ({ page }) => {
    await page.goto(path);
    const band = page.getByRole('region', { name: 'Stay in the know' });
    await expect(band).toHaveCount(1);
    await expect(band).toContainText('/ get the latest episodes of Chesamel Unplugged, straight to your inbox.');
    const order = await page.evaluate(() => {
      const headings = [...document.querySelectorAll('main h2')].map((h) => h.textContent?.trim());
      return [headings.indexOf('Latest episodes'), headings.indexOf('Stay in the know'), headings.indexOf('Feature on our podcast')];
    });
    expect(order[0]).toBeGreaterThanOrEqual(0);
    expect(order[1]).toBe(order[0] + 1);
    expect(order[2]).toBe(order[1] + 1);
  });
}

test('the band’s form has live’s fields in order, no checkbox and posts nothing', async ({ page }) => {
  await page.goto('/insights/podcasts/');
  await expect(form(page)).toHaveAttribute('data-hubspot-form', podcastForm.hubspotFormId);
  const inputs = form(page).locator('input[data-field]');
  await expect(inputs).toHaveCount(podcastForm.fields.length);
  for (const [i, field] of podcastForm.fields.entries()) {
    await expect(inputs.nth(i)).toHaveAttribute('name', field.name);
    await expect(inputs.nth(i)).toHaveAttribute('placeholder', field.placeholder);
    expect(await inputs.nth(i).evaluate((el: HTMLInputElement) => el.required)).toBe(field.required);
    await expect(form(page).getByLabel(field.label, { exact: true })).toHaveCount(1);
  }
  await expect(form(page).getByRole('checkbox')).toHaveCount(0);
  await expect(form(page).getByText(/communications|privacy/i)).toHaveCount(0);

  // An empty submit flags only Email, the one required field.
  await form(page).getByRole('button', { name: podcastForm.submitLabel }).click();
  await expect(form(page).getByLabel('Email', { exact: true })).toHaveAccessibleDescription(formMessages.required);
  await expect(form(page).getByLabel('First Name', { exact: true })).not.toHaveAttribute('aria-invalid');
  await expect(form(page).getByLabel('Last Name', { exact: true })).not.toHaveAttribute('aria-invalid');
  await expect(form(page).getByLabel('Email', { exact: true })).toBeFocused();
  await revealAll(page);
  const errors = await new AxeBuilder({ page }).include('#podcast-newsletter-form').withTags(WCAG_AA).analyze();
  expect(errors.violations).toEqual([]);

  await page.waitForLoadState('networkidle');
  const sent: Request[] = [];
  page.on('request', (request) => sent.push(request));
  await form(page).getByLabel('Email', { exact: true }).fill('test@example.com');
  await form(page).getByRole('button', { name: podcastForm.submitLabel }).click();
  const success = page.locator('#podcast-newsletter-form-success');
  await expect(success).toBeFocused();
  for (const line of podcastForm.success) await expect(success).toContainText(line);
  await expect(form(page)).toBeHidden();
  await page.waitForTimeout(500);
  const origin = new URL(page.url()).origin;
  const sends = sent.filter((r) => r.method() !== 'GET' || new URL(r.url()).origin !== origin || r.resourceType() !== 'image');
  expect(sends.map((r) => `${r.method()} ${r.url()}`)).toEqual([]);
});
