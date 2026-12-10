import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { isDocsOnly, isDocsPath, type ChangedFile } from '../.github/agents/docs-only';

// Docs only (#132): the rule that lets a Markdown-only pull request pass
// `Build and test` and `URL parity on Preview` at once, and the workflow
// wiring that keeps every other pull request on the full run.

const files = (...paths: (string | [string, string])[]): ChangedFile[] =>
  paths.map((p) => (typeof p === 'string' ? { filename: p } : { previous_filename: p[0], filename: p[1] }));
const only = (...paths: (string | [string, string])[]) => isDocsOnly(files(...paths), paths.length);

test.describe('the docs-only rule', () => {
  test('Markdown outside src/, public/ and .github/ is docs (Q1)', () => {
    for (const path of [
      'docs/agents/hiccups.md',
      'docs/adr/0009-site-agents.md',
      'GLOSSARY.md',
      'AGENTS.md',
      'README.md',
      'site-agents/developer/lessons.md',
      'site-agents/reviewer/diary/2026-12-01-pr-130.md',
    ]) {
      expect(isDocsPath(path), path).toBe(true);
    }
  });

  test('page content, agent prompts, public files and non-Markdown are not docs (Q1, Q5)', () => {
    for (const path of [
      'src/content/blog/some-post.md',
      'src/content/pages/who-we-are.md',
      '.github/agents/run-developer.md',
      '.github/ISSUE_TEMPLATE/ticket.md',
      'public/notes.md',
      'site-agents/scopes.json',
      'docs/diagram.png',
      'astro.config.mjs',
      'docs/notes.MD',
      'docs/notes.md.bak',
      '../outside.md',
      '/abs.md',
    ]) {
      expect(isDocsPath(path), path).toBe(false);
    }
  });

  test('a pull request is docs only when every file is', () => {
    expect(only('docs/agents/hiccups.md', 'GLOSSARY.md')).toBe(true);
    expect(only('docs/agents/hiccups.md', 'src/pages/index.astro')).toBe(false);
    expect(only('docs/agents/hiccups.md', 'src/content/pages/home.md')).toBe(false);
    expect(only('AGENTS.md', '.github/agents/run-reviewer.md')).toBe(false);
    expect(only('site-agents/developer/role.md', 'site-agents/scopes.json')).toBe(false);
  });

  test('a rename counts by both paths, so moving a page out of src/ is never docs only', () => {
    expect(only(['src/content/pages/old.md', 'docs/old.md'])).toBe(false);
    expect(only(['docs/old.md', 'src/content/pages/new.md'])).toBe(false);
    expect(only(['docs/old.md', 'docs/archive/old.md'])).toBe(true);
  });

  test('any doubt means the full run', () => {
    expect(isDocsOnly([], 0), 'no files').toBe(false);
    // The files API stops at 3000: a short list may hide a code change.
    expect(isDocsOnly(files('docs/a.md'), 2), 'fewer files than the pull request has').toBe(false);
    expect(isDocsOnly(files('docs/a.md'), Number.NaN), 'an unknown count').toBe(false);
  });
});

test.describe('the workflows', () => {
  const yml = (name: string) => readFileSync(`.github/workflows/${name}`, 'utf8');
  /** One job's block, from its key to the next job's. */
  const job = (file: string, name: string) => {
    const text = yml(file);
    const at = text.indexOf(`\n  ${name}:\n`);
    expect(at, `${file} has a ${name} job`).toBeGreaterThan(-1);
    const next = text.slice(at + 1).search(/\n {2}[a-z-]+:\n/);
    return next < 0 ? text.slice(at) : text.slice(at, at + 1 + next);
  };
  /** Each step's text in a job. */
  const steps = (block: string) => block.split(/\n {6}- /).slice(1);
  const FULL = "if: steps.docs.outputs.only != 'true'";

  // #164: the test work runs in the `shard` job (3 shards); `test` is only the `Build and test` result.
  for (const name of ['shard', 'preview-parity']) {
    test(`ci.yml's ${name} job always runs and skips only its slow steps on docs only`, () => {
      const block = job('ci.yml', name);
      // No path filter on a required check: it would never report (Settled decisions).
      expect(yml('ci.yml')).not.toMatch(/paths(-ignore)?:/);
      expect(block).toContain('rule=.main-rules/.github/agents/docs-only-check.ts');
      expect(block).toContain('else echo "only=false"');
      expect(block).toContain('pull-requests: read');
      for (const step of steps(block)) {
        if (/^(run: |name: (Check|Install|Run))/.test(step) && !step.includes('only == ')) {
          expect(step, `step "${step.split('\n')[0]}" is skipped only on docs only`).toContain(FULL);
        }
      }
    });
  }

  test('URL parity waits for the Cloudflare Preview even on docs only, so the review gate sees it green (Q6)', () => {
    const wait = steps(job('ci.yml', 'preview-parity')).find((s) => s.startsWith('name: Wait for the Cloudflare Preview'));
    expect(wait).toBeDefined();
    expect(wait).not.toContain('steps.docs.outputs.only');
    // The wait uses only gh and jq, so it needs no npm ci.
    expect(wait).not.toMatch(/\bnpx?\b/);
  });

  test('Build and test still builds and tests on every other pull request', () => {
    const block = job('ci.yml', 'shard');
    for (const cmd of ['npm ci', 'npm run check', 'npm run check:toolkit', 'npm test']) {
      // npm test sits inside the shard's script (#164); the others are their own step.
      const has = (s: string) => (cmd === 'npm test' ? /\n\s+npm test -- /.test(s) : s.startsWith(`run: ${cmd}\n`));
      expect(steps(block).some((s) => has(s) && s.includes(FULL)), cmd).toBe(true);
    }
  });

  test('the browser install retries up to 3 times (Q4)', () => {
    for (const block of [job('ci.yml', 'shard'), job('review.yml', 'review')]) {
      expect(block).toContain('for try in 1 2 3; do');
      expect(block).toContain('npx playwright install --with-deps chromium && exit 0');
      expect(block).not.toMatch(/^\s+- run: npx playwright install/m);
    }
  });

  test('the Reviewer still runs on docs only but skips its browser install (Q2)', () => {
    expect(job('review.yml', 'gate')).toContain('docs_only: ${{ steps.gate.outputs.docs_only }}');
    const review = job('review.yml', 'review');
    const install = steps(review).find((s) => s.startsWith("name: Install main's tools"));
    expect(install).toContain("if: needs.gate.outputs.docs_only != 'true'");
    // #1289: or a canary, which has no gate (tests/site-agents-canary.spec.ts).
    expect(review).toContain("!cancelled() && (needs.gate.outputs.go == 'review' ||");
    expect(review).not.toMatch(/if: .*docs_only.*\n\s+runs-on/);
  });
});
