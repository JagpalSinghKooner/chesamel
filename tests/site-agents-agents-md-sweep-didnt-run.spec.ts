import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { TITLES } from '../.github/agents/review-rules';

// #520 (follow-up from #454): AGENTS.md's `review.yml` paragraph said the sweep
// finds heads with "no `Agent review`", but since #454 (pull request #518) a
// "didn't run" `Agent review` (titled `Red check`) doesn't count as a review:
// the sweep reviews that head once its checks are green, with no new commit.

const sweepLine = () => {
  const line = readFileSync('AGENTS.md', 'utf8')
    .split('\n')
    .find((l) => l.startsWith('- **`review.yml`**'));
  expect(line, 'AGENTS.md has its `review.yml` bullet').toBeTruthy();
  return line!;
};

test('AGENTS.md says the sweep counts a "didn\'t run" Agent review as no review (#454)', () => {
  const line = sweepLine();
  expect(line).toContain(`\`${TITLES['red-check']}\``);
  expect(line).toContain('#454');
  expect(line).toMatch(/didn't run.{0,80}(isn't|doesn't count as) (a|one) review/);
  expect(line).toContain('`Policy check` has finished');
  expect(line).toContain('tests/site-agents-review-sweep-didnt-run.spec.ts');
});
