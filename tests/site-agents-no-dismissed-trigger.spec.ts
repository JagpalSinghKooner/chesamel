import { test, expect } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import { parse } from 'yaml';

// #310: `run.ts` posts `Policy check` into the commit's oldest Actions check
// suite. A push dismisses the Project Manager's approval in the same second as
// its own runs start, so a workflow on `pull_request_review: dismissed` could
// take that oldest suite, and the merge box ignores a check filed in a
// `pull_request_review` run's suite (#239 and #275 stayed blocked). Even a
// skipped run creates a suite, so no workflow may listen to `dismissed`.

const files = readdirSync('.github/workflows').filter((f) => f.endsWith('.yml'));

test('no dismissed trigger: some workflows do listen to pull_request_review', () => {
  const listening = files.filter((f) => parse(readFileSync(`.github/workflows/${f}`, 'utf8')).on?.pull_request_review !== undefined);
  expect(listening).toContain('policy.yml');
});

for (const file of files) {
  test(`no dismissed trigger: ${file} never runs on a dismissed review`, () => {
    const review = parse(readFileSync(`.github/workflows/${file}`, 'utf8')).on?.pull_request_review;
    if (review === undefined) return;
    // A bare `pull_request_review:` (null) or one without `types` means every action, dismissed included.
    expect(review?.types, `${file} must list pull_request_review types`).toBeDefined();
    expect(review.types).not.toContain('dismissed');
  });
}
