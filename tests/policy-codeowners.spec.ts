import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { PM_ONLY_PATHS } from '../.github/policy/policy.ts';

// #642 (settled 6 Dec 2026, ADR-0014 decision 2): GitHub's ruleset on `main`
// requires a code-owner review, so whatever .github/CODEOWNERS owns waits for
// the Project Manager even when the `Policy check` lets a green `Agent review`
// clear it. CODEOWNERS therefore lists exactly the Project Manager's list
// (PM_ONLY_PATHS: the gates, the Slack relay, code that runs with secrets and
// the dependency files since #1160, URLs and redirects, forms and HubSpot), no more
// and no less. Page deletion is a status, not a path, so only the `Policy
// check` enforces it.

const GATES = ['.github/workflows/**', '.github/policy/**', '.github/CODEOWNERS', 'site-agents/**', '.claude/**', 'AGENTS.md', 'docs/adr/**'];

/** CODEOWNERS' owned patterns, written as policy.ts writes them (`/urls/` → `urls/**`). */
function owned(text: string): { pattern: string; owners: string[] }[] {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
    .map((l) => {
      const [raw, ...owners] = l.split(/\s+/);
      const path = raw.replace(/^\//, '');
      return { pattern: path.endsWith('/') ? `${path}**` : path, owners };
    });
}

const codeowners = owned(readFileSync('.github/CODEOWNERS', 'utf8'));

test.describe('CODEOWNERS follows the Policy check (#642)', () => {
  test('every line is owned by the Project Manager alone', () => {
    for (const c of codeowners) expect(c.owners, c.pattern).toEqual(['@JagpalSinghKooner']);
  });

  test('every CODEOWNERS path is on PM_ONLY_PATHS', () => {
    const extra = codeowners.map((c) => c.pattern).filter((p) => !PM_ONLY_PATHS.includes(p));
    expect(extra).toEqual([]);
  });

  test('every PM_ONLY_PATHS path is on CODEOWNERS', () => {
    const missing = PM_ONLY_PATHS.filter((p) => !codeowners.some((c) => c.pattern === p));
    expect(missing).toEqual([]);
  });

  test('every gate is on PM_ONLY_PATHS and CODEOWNERS', () => {
    for (const g of GATES) {
      expect(PM_ONLY_PATHS, g).toContain(g);
      expect(codeowners.map((c) => c.pattern), g).toContain(g);
    }
  });

  test('design tokens, GLOSSARY.md, docs/agents and the rest of .github are owned by no one', () => {
    const patterns = codeowners.map((c) => c.pattern);
    for (const p of ['src/styles/theme.css', 'src/data/theme.ts', 'src/design-system/colours.ts', 'GLOSSARY.md', 'docs/agents/**', '.github/**', '.github/ISSUE_TEMPLATE/**']) {
      expect(patterns, p).not.toContain(p);
    }
  });

  test('#1160: code that runs with secrets and the dependency files are on both lists', () => {
    for (const p of ['.github/agents/**', '.github/actions/**', 'scripts/**', 'package.json', 'package-lock.json', '.node-version']) {
      expect(PM_ONLY_PATHS, p).toContain(p);
      expect(codeowners.map((c) => c.pattern), p).toContain(p);
    }
  });
});
