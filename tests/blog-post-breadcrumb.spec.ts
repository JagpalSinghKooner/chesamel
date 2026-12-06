import { expect, test } from '@playwright/test';

// A Blog Post's breadcrumb copies live's (#457): Home / Insights / Blog / the
// post's title, the title the current page. `text.mjs` on live, 6 Dec 2026,
// printed that trail for a Blog Post and for a former News Post alike.
const posts = [
  ['/what-can-programmatic-marketing-do-for-your-business/', 'Programmatic Marketing: What can it do for my business?'],
  ['/news/mental-health-in-the-workplace/', 'Mental Health In The Workplace'],
] as const;

for (const [path, title] of posts) {
  test(`${path} shows Home / Insights / Blog / its title, and its BreadcrumbList says the same`, async ({ page }) => {
    await page.goto(path);
    const trail = page.getByRole('navigation', { name: 'Breadcrumb' }).first();
    const steps = trail.locator('li:not([data-slot="breadcrumb-separator"])');
    await expect(steps).toHaveText(['Home', 'Insights', 'Blog', title]);
    await expect(trail.getByRole('link', { name: 'Blog', exact: true })).toHaveAttribute('href', '/insights/blog/');
    await expect(trail.locator('[aria-current="page"]')).toHaveText(title);

    const nodes = await page.locator('script[type="application/ld+json"]').evaluateAll((scripts) =>
      scripts.flatMap((s) => {
        const data = JSON.parse(s.textContent ?? '{}');
        return (data['@graph'] ?? [data]) as Record<string, unknown>[];
      }),
    );
    const list = nodes.find((n) => n['@type'] === 'BreadcrumbList');
    const names = ((list?.itemListElement ?? []) as { name: string }[]).map((item) => item.name);
    expect(names).toEqual(['Home', 'Insights', 'Blog', title]);
  });
}
