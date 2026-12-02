// The local test server must answer like Cloudflare Pages, or the parity
// check would pass locally and fail on the Preview (or the other way round).
import { test, expect } from '@playwright/test';
import { parseRedirects, route } from '../scripts/serve-dist';

const files = new Set(['index.html', '404.html', 'favicon.svg', 'contact/index.html', 'insights/blog/index.html']);
const site = (redirects = '') => ({ redirects: parseRedirects(redirects), exists: (f: string) => files.has(f) });

test('a _redirects line sends its address on with its status', () => {
  const s = site('# old address\n/contact-us/  /contact/  301\n');
  expect(route('/contact-us/', s)).toEqual({ status: 301, location: '/contact/' });
});

test('a built page is served at its address', () => {
  expect(route('/', site())).toEqual({ status: 200, file: 'index.html' });
  expect(route('/contact/', site())).toEqual({ status: 200, file: 'contact/index.html' });
  expect(route('/favicon.svg', site())).toEqual({ status: 200, file: 'favicon.svg' });
});

// Measured on chesamel.pages.dev: /insights/blog 308s to /insights/blog/,
// /404 serves 404.html with 200, /404.html 308s to /404, /nope is a 404.
test('addresses follow Cloudflare pretty URLs', () => {
  expect(route('/insights/blog', site())).toEqual({ status: 308, location: '/insights/blog/' });
  expect(route('/404', site())).toEqual({ status: 200, file: '404.html' });
  expect(route('/404.html', site())).toEqual({ status: 308, location: '/404' });
  expect(route('/contact/index.html', site())).toEqual({ status: 308, location: '/contact/' });
  expect(route('/nope', site())).toEqual({ status: 404, file: '404.html' });
});

test('an Arabic address matches its _redirects line whether written raw or percent-encoded', () => {
  const asked = encodeURI('/ar/المملكة-العربية-السعودية/');
  expect(route(asked, site('/ar/المملكة-العربية-السعودية/ /contact/ 301'))).toEqual({ status: 301, location: '/contact/' });
  expect(route(asked, site(`${asked} /contact/ 301`))).toEqual({ status: 301, location: '/contact/' });
});

test('only a file named index.html loses its name when .html is dropped', () => {
  const s = { redirects: [], exists: (f: string) => f === 'blog/myindex.html' };
  expect(route('/blog/myindex.html', s)).toEqual({ status: 308, location: '/blog/myindex' });
});

// Measured on a Preview: /insights/blog?x=1 308s to /insights/blog/?x=1.
test('the trailing-slash redirect keeps the query string', () => {
  expect(route('/insights/blog', site(), '?x=1')).toEqual({ status: 308, location: '/insights/blog/?x=1' });
});

test('placeholder rules are refused, since only exact addresses and * are served', () => {
  expect(() => parseRedirects('/old/:slug /new/:slug 301')).toThrow('Only exact addresses and * are supported');
});

// Cloudflare's * greedily matches any characters, / included, and :splat in
// the target stands for them (#90).
test('a * line sends every address under it on, with :splat filled in', () => {
  const s = site('/team-members/* /who-we-are/our-team/ 301\n/old/* /new/:splat 301');
  expect(route('/team-members/anything/', s)).toEqual({ status: 301, location: '/who-we-are/our-team/' });
  expect(route('/team-members/a/b', s)).toEqual({ status: 301, location: '/who-we-are/our-team/' });
  expect(route('/old/x/y/', s)).toEqual({ status: 301, location: '/new/x/y/' });
  expect(route('/team-membersx/', s)).toEqual({ status: 404, file: '404.html' });
});

test('the first matching line wins', () => {
  const s = site('/old/kept/ /contact/ 301\n/old/* / 301');
  expect(route('/old/kept/', s)).toEqual({ status: 301, location: '/contact/' });
  expect(route('/old/other/', s)).toEqual({ status: 301, location: '/' });
});
