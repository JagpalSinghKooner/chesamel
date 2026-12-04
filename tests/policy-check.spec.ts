import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { APPROVAL_ONLY_MARKER, evaluate, report } from '../.github/policy/policy';
import { FIXTURES } from '../.github/policy/fixtures';

// The `Policy check` rules (#16), one fixture pull request per case.
for (const f of FIXTURES) {
  test(`policy: ${f.name}`, () => {
    const result = evaluate(f.input);
    expect(result.conclusion).toBe(f.conclusion);
    if (f.rules) expect(result.failures.map((x) => x.rule)).toEqual(f.rules);
    if (f.approvalOnly !== undefined) expect(result.approvalOnly).toBe(f.approvalOnly);
  });
}

test('policy: a risky-path failure names its files', () => {
  const result = evaluate(FIXTURES.find((f) => f.name.startsWith('the redirects without'))!.input);
  expect(result.failures[0].files).toEqual(['public/_redirects (a rule or risky path)']);
});

test('policy: an approval-only failure is marked in the check output, and no other is', () => {
  const waiting = report(evaluate(FIXTURES.find((f) => f.name === 'a push after the approval fails again')!.input));
  expect(waiting.title).toContain('approval only');
  expect(waiting.summary).toContain(APPROVAL_ONLY_MARKER);
  const mixed = report(evaluate(FIXTURES.find((f) => f.name === 'attribution next to a risky path is not approval-only')!.input));
  expect(mixed.summary).not.toContain(APPROVAL_ONLY_MARKER);
  expect(mixed.summary).toContain('**risky-path:**');
  expect(mixed.summary).toContain('**ai-attribution:**');
});

test('policy: the workflow never checks out or runs the pull request, and holds a secret only in its main-only job', () => {
  const yml = readFileSync('.github/workflows/policy.yml', 'utf8');
  expect(yml).toMatch(/pull_request_target:\n\s+types: \[opened, synchronize\]\n/);
  expect(yml).toMatch(/pull_request_review:\n\s+types: \[submitted\]\n/);
  expect(yml).not.toMatch(/^\s+pull_request:/m);
  expect(yml).toMatch(/ref: main\n/);
  expect(yml).not.toMatch(/head\.(sha|ref)|github\.head_ref|merge_commit/);
  // #377: only the posting job holds chesamel-bot's key, through the main-only
  // `agents` environment; tests/site-agents-policy-as-bot.spec.ts checks it job by job.
  expect(yml.match(/^\s+environment:/gm)).toHaveLength(1);
  expect(yml).toMatch(/environment: agents\n/);
  expect(yml).toMatch(/^permissions: \{\}$/m);
  expect(yml).not.toMatch(/npm (ci|install)|npx /);
});

test('policy: the job is not itself named Policy check', () => {
  // The ruleset requires the check run the script posts on the head commit.
  expect(readFileSync('.github/workflows/policy.yml', 'utf8')).not.toMatch(/name: Policy check/);
});
