import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

// Jobs that check out .github/agents alone (the Agent review's Verdict, the
// status issue, Role context steps) can't reach .github/policy, so a file in
// .github/agents that imported ../policy/slack-approved.ts crashed them (#978).
// The Policy check keeps its own copy; the two stay byte-for-byte equal.
test.describe('slack-approved.ts copy (#978)', () => {
  test('the .github/agents copy matches the .github/policy one', () => {
    expect(readFileSync('.github/agents/slack-approved.ts', 'utf8')).toBe(readFileSync('.github/policy/slack-approved.ts', 'utf8'));
  });

  test('slack-approval.ts, which verdict.ts imports, reads nothing from ../policy/', () => {
    expect(readFileSync('.github/agents/slack-approval.ts', 'utf8')).not.toMatch(/from\s+['"]\.\.\/policy\//);
  });
});
