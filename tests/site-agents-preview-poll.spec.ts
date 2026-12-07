import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

// #576: the Actions job token has 1,000 GitHub API calls an hour per
// repository, and ran out on 5 and 6 Dec 2026. CI's "Wait for the Cloudflare
// Preview" step read the `Cloudflare Pages` check run every 15 seconds with that
// token, up to 80 calls per push. It now reads it every 60 seconds, and since
// #791 for at most 10 minutes, so up to 11.

const ci = readFileSync('.github/workflows/ci.yml', 'utf8');
const start = ci.indexOf('- name: Wait for the Cloudflare Preview');
const step = ci.slice(start, ci.indexOf('\n      - name:', start + 1));

test('the Preview wait polls every 60 seconds, not every 15', () => {
  expect(start).toBeGreaterThan(-1);
  expect(step).toContain('GH_TOKEN: ${{ github.token }}');
  expect(step).toMatch(/^\s+sleep 60$/m);
  expect(step).not.toMatch(/sleep 15\b/);
});

test('it gives Cloudflare 10 minutes (#791), inside the job\'s 25', () => {
  expect(step).toContain('deadline=$((SECONDS + 600))');
  expect(step).not.toContain('1200');
  const job = ci.slice(ci.indexOf('  preview-parity:'));
  expect(job).toMatch(/timeout-minutes: 25/);
});

test('it reads the check run once per poll', () => {
  expect(step.match(/gh api /g)).toHaveLength(1);
});
