import { test, expect } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

// #334, from #309's review: tests/site-agents-hold-unchecked-reader.spec.ts
// keeps every caller of the hold's unchecked reader, readUncheckedHoldInput(),
// inside .github/policy/hold.ts, but it scans .ts files only. A .mjs or .js
// script, or a workflow's inline step, could call it unnoticed and let a
// superseded run (#292) lift the hold. This scan covers those files too. The
// one allowed caller, hold.ts, is a .ts file outside this scan, so nothing
// here may name it.

const SKIP = new Set(['node_modules', '.worktrees', '.git', 'docs', 'tests', 'dist', '.astro']);

const WORKFLOWS = '.github/workflows/';

/** True for a .mjs or .js file anywhere, or a .yml or .yaml file directly under .github/workflows/. */
function scanned(path: string): boolean {
  if (path.endsWith('.mjs') || path.endsWith('.js')) return true;
  if (!path.startsWith(WORKFLOWS) || path.slice(WORKFLOWS.length).includes('/')) return false;
  return path.endsWith('.yml') || path.endsWith('.yaml');
}

/** Every scanned file outside the skipped folders, as a repo-relative path with forward slashes. */
function scriptFiles(dir = '.'): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const path = join(dir, entry.name);
    const rel = relative('.', path).split(sep).join('/');
    if (entry.isDirectory()) out.push(...scriptFiles(path));
    else if (entry.isFile() && scanned(rel)) out.push(rel);
  }
  return out;
}

const UNCHECKED = /\breadUncheckedHoldInput\b/;
const files = scriptFiles();

test('the scan sees scripts and workflows, and nothing under docs/ or tests/', () => {
  for (const f of [
    'scripts/bot-token.mjs',
    'scripts/copy-live-upload.mjs',
    'astro.config.mjs',
    '.github/workflows/policy.yml',
    '.github/workflows/status.yml',
    '.github/workflows/production-check.yml',
    '.github/workflows/production-hold.yml',
    '.github/workflows/dispatcher.yml',
  ]) {
    expect(files).toContain(f);
  }
  expect(files.some((f) => f.startsWith('docs/') || f.startsWith('tests/'))).toBe(false);
  expect(files.some((f) => f.endsWith('.ts'))).toBe(false);
});

test('no .mjs, .js or workflow file names readUncheckedHoldInput', () => {
  expect(files.filter((f) => UNCHECKED.test(readFileSync(f, 'utf8')))).toEqual([]);
});

test('the pattern catches a call in a script and in a workflow step', () => {
  const mjs = "import { readUncheckedHoldInput } from '../.github/policy/hold.ts';\nawait readUncheckedHoldInput(get);\n";
  const yml = "      - run: node -e \"import('./.github/policy/hold.ts').then((m) => m.readUncheckedHoldInput(get))\"\n";
  expect(UNCHECKED.test(mjs)).toBe(true);
  expect(UNCHECKED.test(yml)).toBe(true);
  expect(UNCHECKED.test('await readCheckedHoldInput(get);')).toBe(false);
  expect(scanned('scripts/x.mjs')).toBe(true);
  expect(scanned('src/x.js')).toBe(true);
  expect(scanned('.github/workflows/x.yml')).toBe(true);
  expect(scanned('.github/workflows/x.yaml')).toBe(true);
  expect(scanned('.github/actions-policies.json')).toBe(false);
  expect(scanned('.github/workflows/nested/x.yml')).toBe(false);
});
