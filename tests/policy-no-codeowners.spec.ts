import { test, expect } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { PM_ONLY_PATHS } from '../.github/policy/policy.ts';
import * as statusRules from '../.github/agents/status-rules.ts';

// #1049 (ADR-0018 decision 4): the `Policy check`, with the Project Manager's
// Approve press in Slack (#1046), is the one place their list is enforced.
// GitHub's code-owner list is gone, and nothing reads or names it.

const GATES = ['.github/workflows/**', '.github/policy/**', 'site-agents/**', '.claude/**', 'AGENTS.md', 'docs/adr/**'];

test.describe('no CODEOWNERS: the Policy check is the one list (#1049)', () => {
  test('there is no .github/CODEOWNERS file', () => {
    expect(existsSync('.github/CODEOWNERS')).toBe(false);
  });

  test("PM_ONLY_PATHS doesn't name CODEOWNERS", () => {
    expect(PM_ONLY_PATHS).not.toContain('.github/CODEOWNERS');
  });

  test('every gate is still on PM_ONLY_PATHS', () => {
    for (const g of GATES) expect(PM_ONLY_PATHS, g).toContain(g);
  });

  test('#1160: code that runs with secrets and the dependency files are on PM_ONLY_PATHS', () => {
    for (const p of ['.github/agents/**', '.github/actions/**', 'scripts/**', 'package.json', 'package-lock.json', '.node-version']) {
      expect(PM_ONLY_PATHS, p).toContain(p);
    }
  });

  test("no Role's scope names CODEOWNERS", () => {
    expect(readFileSync('site-agents/scopes.json', 'utf8')).not.toContain('CODEOWNERS');
  });

  test('the status issue has no code-owner wait', () => {
    expect(Object.keys(statusRules)).not.toContain('codeOwnerWait');
    expect(readFileSync('.github/agents/status.ts', 'utf8')).not.toMatch(/code-?owner/i);
    expect(readFileSync('.github/agents/status-rules.ts', 'utf8')).not.toMatch(/code-?owner/i);
  });
});
