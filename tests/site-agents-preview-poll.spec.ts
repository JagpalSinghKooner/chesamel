import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { PREVIEW_WAIT_MINUTES, waitForPreview } from '../.github/agents/preview-retry.ts';

// #576: the Actions job token has 1,000 GitHub API calls an hour per
// repository, and ran out on 5 and 6 Dec 2026. CI's "Wait for the Cloudflare
// Preview" step read the `Cloudflare Pages` check run every 15 seconds with that
// token, up to 80 calls per push. It reads it every 60 seconds, and since
// #1063 for at most 30 minutes (preview-wait.ts), so up to 31 per watched
// commit.

const ci = readFileSync('.github/workflows/ci.yml', 'utf8');
const start = ci.indexOf('- name: Wait for the Cloudflare Preview');
const step = ci.slice(start, ci.indexOf('\n      - name:', start + 1));

async function polls(candidates: string[]) {
  const sleeps: number[] = [];
  let reads = 0;
  let clock = 0;
  await waitForPreview({
    candidates,
    checks: async () => (reads++, []),
    sleep: async (ms) => void (sleeps.push(ms), (clock += ms)),
    now: () => clock,
  });
  return { sleeps, reads };
}

test('the Preview wait runs on the job token and polls every 60 seconds, not every 15', async () => {
  expect(start).toBeGreaterThan(-1);
  expect(step).toContain('GITHUB_TOKEN: ${{ github.token }}');
  const { sleeps } = await polls(['a'.repeat(40)]);
  expect(new Set(sleeps)).toEqual(new Set([60_000]));
});

test(`it gives Cloudflare ${PREVIEW_WAIT_MINUTES} minutes (#1063), inside the job's 50`, async () => {
  expect(PREVIEW_WAIT_MINUTES).toBe(30);
  const { sleeps } = await polls(['a'.repeat(40)]);
  expect(sleeps).toHaveLength(30);
  const job = ci.slice(ci.indexOf('  preview-parity:'));
  expect(job).toMatch(/timeout-minutes: 50/);
});

test('it reads each watched commit once per poll', async () => {
  const one = await polls(['a'.repeat(40)]);
  expect(one.reads).toBe(31);
  const two = await polls(['a'.repeat(40), 'b'.repeat(40)]);
  expect(two.reads).toBe(62);
});
