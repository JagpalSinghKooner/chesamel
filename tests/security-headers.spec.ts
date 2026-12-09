// Security headers (#1178, ADR-0019): every page answers with an enforcing
// Content Security Policy (#1211; report-only until then), X-Frame-Options and
// Permissions-Policy, and chesamel.com with HSTS. The policy's script-src
// carries the hash of every inline script on the built pages
// (scripts/csp-hashes.ts), and the local server applies dist/_headers as
// Cloudflare Pages does (scripts/serve-dist.ts), so the per-page check below
// fails CI for any page in tests/pages.ts that breaks the policy.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { inlineScriptHashes, withScriptHashes, PLACEHOLDER, MAX_LINE } from '../scripts/csp-hashes';
import { parseHeaders, headersFor } from '../scripts/serve-dist';
import { pages } from './pages';

const sha = (body: string) => `'sha256-${createHash('sha256').update(body, 'utf8').digest('base64')}'`;

test('hashes each inline script a browser runs, and no other', () => {
  const html = [
    '<script>a()</script>',
    '<script type="module">b()</script>',
    '<script type="application/ld+json">{"x":1}</script>',
    '<script type="module" src="/_astro/c.js"></script>',
    "<script data-x='1'>\n  d();\n</script>",
  ].join('');
  expect(inlineScriptHashes(html)).toEqual([sha('a()'), sha('b()'), sha('\n  d();\n')]);
});

test('swaps the placeholder for each hash once, sorted', () => {
  const headers = `/*\n  Content-Security-Policy: script-src 'self' ${PLACEHOLDER}\n`;
  expect(withScriptHashes(headers, ["'sha256-b'", "'sha256-a'", "'sha256-b'"])).toBe(
    "/*\n  Content-Security-Policy: script-src 'self' 'sha256-a' 'sha256-b'\n",
  );
});

test("refuses a _headers with no placeholder, or a line over Cloudflare's limit", () => {
  expect(() => withScriptHashes('/*\n  X-Frame-Options: DENY\n', [])).toThrow(PLACEHOLDER);
  const many = Array.from({ length: 60 }, (_, i) => sha(String(i)));
  expect(() => withScriptHashes(`/*\n  Content-Security-Policy: script-src ${PLACEHOLDER}\n`, many)).toThrow(String(MAX_LINE));
});

test('the local server applies _headers rules by path, and never a full-URL rule', () => {
  const rules = parseHeaders('# c\nhttps://:project.pages.dev/*\n  X-Robots-Tag: noindex\n\n/*\n  X-Frame-Options: DENY\n  A: b: c\n/blog/:slug/\n  X-One: 1\n');
  expect(headersFor('/', rules)).toEqual([['X-Frame-Options', 'DENY'], ['A', 'b: c']]);
  expect(headersFor('/blog/post/', rules)).toEqual([['X-Frame-Options', 'DENY'], ['A', 'b: c'], ['X-One', '1']]);
  expect(headersFor('/blog/a/b/', rules)).toEqual([['X-Frame-Options', 'DENY'], ['A', 'b: c']]);
});

// public/_headers is what Cloudflare reads; the rules the ticket settles.
test('public/_headers sets every security header the ticket names', () => {
  const rules = parseHeaders(readFileSync('public/_headers', 'utf8'));
  const all = Object.fromEntries(headersFor('/', rules));
  // Enforcing since #1211: the browser blocks what the policy doesn't allow.
  const csp = all['Content-Security-Policy'];
  for (const directive of [
    "default-src 'self'",
    `script-src 'self' 'wasm-unsafe-eval' ${PLACEHOLDER} `,
    'https://js.hs-scripts.com',
    'https://static.cloudflareinsights.com',
    'frame-src https://www.youtube-nocookie.com',
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
  ]) {
    expect(csp, directive).toContain(directive);
  }
  expect(all['Content-Security-Policy-Report-Only']).toBeUndefined();
  expect(all['X-Frame-Options']).toBe('DENY');
  expect(all['Permissions-Policy']).toBe('camera=(), microphone=(), geolocation=()');
  expect(all['Strict-Transport-Security']).toBeUndefined();
  const hsts = rules.find((rule) => rule.pattern === 'https://chesamel.com/*');
  expect(hsts?.headers).toEqual([['Strict-Transport-Security', 'max-age=31536000; includeSubDomains']]);
});

// The browser fires securitypolicyviolation for everything the policy blocks;
// this records each one from the first moment of the page, so every page in
// tests/pages.ts, and every page added to it later, must break no rule (#1211).
const recordViolations = () => {
  (window as unknown as { cspViolations: string[] }).cspViolations = [];
  document.addEventListener('securitypolicyviolation', (event) => {
    (window as unknown as { cspViolations: string[] }).cspViolations.push(`${event.violatedDirective} ${event.blockedURI} ${event.sourceFile}:${event.lineNumber}`);
  });
};
const violations = (page: import('@playwright/test').Page) => page.evaluate(() => (window as unknown as { cspViolations: string[] }).cspViolations);

for (const path of pages) {
  test(`${path} breaks no rule of the policy`, async ({ page }) => {
    await page.addInitScript(recordViolations);
    await page.goto(path, { waitUntil: 'load' });
    expect(await violations(page)).toEqual([]);
  });
}

// Loading a page never opens search, so the per-page check never runs
// Pagefind, whose WebAssembly needs script-src 'wasm-unsafe-eval' (#1211's
// first CI run: every search test failed with the policy enforcing).
test('site search finds results and breaks no rule of the policy', async ({ page }) => {
  await page.addInitScript(recordViolations);
  await page.goto('/');
  await page.locator('header').getByRole('button', { name: 'Search' }).click();
  const panel = page.getByRole('dialog', { name: 'Search' });
  await panel.getByRole('searchbox').fill('Cloudscene');
  await expect(panel.locator('.pf-result-link').first()).toBeVisible();
  expect(await violations(page)).toEqual([]);
});

// The check above can fail: an inline script the build never hashed is
// reported, and, the policy enforcing, never runs.
test('an inline script the build never hashed is blocked and reported', async ({ page }) => {
  await page.addInitScript(recordViolations);
  await page.goto('/');
  await page.evaluate(() => {
    const script = document.createElement('script');
    script.textContent = 'window.unhashed = 1;';
    document.body.append(script);
  });
  await expect.poll(() => violations(page)).toContainEqual(expect.stringContaining('script-src'));
  expect(await page.evaluate(() => (window as unknown as { unhashed?: number }).unhashed)).toBeUndefined();
});

// Against the built site: the local server locally, the Preview in CI's URL
// parity job (BASE_URL), where Cloudflare reads the built dist/_headers.
test('a page answers with the security headers, its inline scripts hashed', async ({ request }) => {
  for (const path of ['/', '/insights/blog/', '/contact/']) {
    const response = await request.get(path);
    const headers = response.headers();
    expect(headers['x-frame-options'], path).toBe('DENY');
    expect(headers['permissions-policy'], path).toBe('camera=(), microphone=(), geolocation=()');
    expect(headers['content-security-policy-report-only'], path).toBeUndefined();
    const csp = headers['content-security-policy'];
    expect(csp, path).toContain("frame-ancestors 'none'");
    expect(csp, path).not.toContain(PLACEHOLDER);
    for (const hash of inlineScriptHashes(await response.text())) expect(csp, `${path} ${hash}`).toContain(hash);
  }
});
