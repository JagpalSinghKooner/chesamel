import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { recheckWait, SWEEP_GRACE_MINUTES } from '../.github/agents/review-rules';

// #1066 (follow-up from #1030): pull request #1061 put review.yml's scheduled
// sweep and review-sweep.yml in one `review-sweep` concurrency group and made a
// sweep that skipped a head only for the grace look at it once more after the
// grace (recheckWait). AGENTS.md's `review.yml` bullet said neither.

const sweepLine = () => {
  const line = readFileSync('AGENTS.md', 'utf8')
    .split('\n')
    .find((l) => l.startsWith('- **`review.yml`**'));
  expect(line, 'AGENTS.md has its `review.yml` bullet').toBeTruthy();
  return line!;
};

test('both sweeps share the review-sweep concurrency group on main', () => {
  const event = parse(readFileSync('.github/workflows/review-sweep.yml', 'utf8'));
  const review = parse(readFileSync('.github/workflows/review.yml', 'utf8'));
  expect(event.concurrency.group).toBe('review-sweep');
  expect(review.jobs.sweep.concurrency.group).toBe('review-sweep');
});

test('a skip for the grace alone is looked at again after the grace (recheckWait)', () => {
  const now = 1_000_000;
  expect(recheckWait([{ do: 'skip', why: 'grace', recheckAt: now + 60_000 }], now)).toBeGreaterThan(60_000);
  expect(recheckWait([{ do: 'skip', why: 'other' }], now)).toBeNull();
});

test('AGENTS.md says both sweeps share the review-sweep group and look again after the grace (#1030)', () => {
  const line = sweepLine();
  expect(line).toContain('`review-sweep` concurrency group');
  expect(line).toMatch(/never run at once/);
  expect(line).toContain('`recheckWait()`');
  expect(line).toMatch(/looks at that head once more/);
  expect(line).toContain('#1030');
  expect(line).toContain(`\`SWEEP_GRACE_MINUTES\` (${SWEEP_GRACE_MINUTES})`);
  expect(line).toContain('tests/site-agents-review-sweep-after-grace.spec.ts');
});
