// :splat is filled literally, every time it appears (#235): a string
// replacement would expand $& and the like, and fill only the first.
import { test, expect } from '@playwright/test';
import { parseRedirects, route } from '../scripts/serve-dist';

const site = (redirects: string) => ({ redirects: parseRedirects(redirects), exists: () => false });

test('a path containing $& is copied into :splat as is', () => {
  const s = site('/old/* /new/:splat 301');
  expect(route('/old/a$&b/', s)).toEqual({ status: 301, location: '/new/a$&b/' });
  expect(route("/old/$'$`$$/", s)).toEqual({ status: 301, location: "/new/$'$`$$/" });
});

test('a target with two :splats fills both', () => {
  const s = site('/old/* /new/:splat/again/:splat 301');
  expect(route('/old/x/y', s)).toEqual({ status: 301, location: '/new/x/y/again/x/y' });
});
