// A Preview is never indexed (#54): Cloudflare Pages sends X-Robots-Tag
// noindex on every *.pages.dev address (public/_headers). Runs only against a
// deployed Preview (BASE_URL); the local server has no such rule.
import { test, expect } from '@playwright/test';

const preview = process.env.BASE_URL?.includes('.pages.dev');

test('a Preview tells search engines not to index it', async ({ request }) => {
  test.skip(!preview, 'Only a Preview on *.pages.dev sends the header');
  for (const path of ['/', '/insights/blog/', '/robots.txt']) {
    expect((await request.get(path)).headers()['x-robots-tag'], path).toBe('noindex');
  }
});

// The security headers (#1178) reach the Preview: CI's URL parity job runs
// this file against it, with the hashes the build wrote into dist/_headers.
test('a Preview answers with the security headers', async ({ request }) => {
  test.skip(!preview, 'Only a deployed Preview reads Cloudflare’s _headers');
  for (const path of ['/', '/insights/blog/']) {
    const response = await request.get(path);
    const headers = response.headers();
    expect(headers['x-frame-options'], path).toBe('DENY');
    expect(headers['permissions-policy'], path).toBe('camera=(), microphone=(), geolocation=()');
    // Enforcing since #1211, report-only no longer.
    expect(headers['content-security-policy-report-only'], path).toBeUndefined();
    const csp = headers['content-security-policy'] ?? '';
    for (const directive of ["default-src 'self'", 'frame-src https://www.youtube-nocookie.com', "frame-ancestors 'none'", "object-src 'none'", "base-uri 'self'"]) {
      expect(csp, `${path} ${directive}`).toContain(directive);
    }
    expect(csp, path).not.toContain('INLINE_SCRIPT_HASHES');
    expect(csp, path).toMatch(/script-src 'self' 'wasm-unsafe-eval' 'sha256-/);
  }
});
