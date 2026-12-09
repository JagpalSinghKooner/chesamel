import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

// #942: a local Playwright run leaves playwright-report/ in the checkout, and
// `astro check` (npm run check) read its bundled trace/sw.bundle.js, printing
// about 13 MB of hints (hiccup 2026-12-08-923-astro-check-reads-playwright-report).
// tsconfig.json's `exclude` keeps it out of the check, and since #1036 the
// test-results/ folder a failing run leaves too.

const tsconfig = JSON.parse(readFileSync('tsconfig.json', 'utf8')) as {
  include?: string[];
  exclude?: string[];
};

test('tsconfig.json leaves playwright-report/ out of astro check (#942)', () => {
  expect(tsconfig.exclude).toContain('playwright-report');
});

test('tsconfig.json leaves test-results/ out of astro check (#1036)', () => {
  expect(tsconfig.exclude).toContain('test-results');
});

test('tsconfig.json still leaves dist/ out and includes the rest (#942)', () => {
  expect(tsconfig.exclude).toContain('dist');
  expect(tsconfig.include).toContain('**/*');
});
