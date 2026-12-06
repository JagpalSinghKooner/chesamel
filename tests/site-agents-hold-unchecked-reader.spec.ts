import { test, expect } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

// #309: the hold's unchecked reader returns runs with no `checked` mark, and
// an unmarked run counts as passing, so a superseded run (#292) would lift
// the hold through it. Only .github/policy/hold.ts may call it; every other
// caller goes through readHold() or readCheckedHoldInput(). The status issue's
// last good line reads as many runs as the rollback does.

const SKIP = new Set(['node_modules', '.worktrees', '.git', 'tests', 'dist', '.astro']);

/** Every .ts file in the repository outside node_modules, .worktrees and tests/, as a repo-relative path with forward slashes. */
function tsFiles(dir = '.'): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...tsFiles(path));
    else if (entry.isFile() && entry.name.endsWith('.ts')) out.push(relative('.', path).split(sep).join('/'));
  }
  return out;
}

const files = tsFiles();
const mentioning = (name: RegExp) => files.filter((f) => name.test(readFileSync(f, 'utf8')));

test('the scan sees the hold and its callers', () => {
  for (const f of ['.github/policy/hold.ts', '.github/policy/hold-run.ts', '.github/agents/status.ts', '.github/agents/dispatch.ts']) {
    expect(files).toContain(f);
  }
  expect(files.some((f) => f.startsWith('tests/'))).toBe(false);
});

test('no file outside .github/policy/hold.ts and tests/ names readUncheckedHoldInput', () => {
  expect(mentioning(/\breadUncheckedHoldInput\b/)).toEqual(['.github/policy/hold.ts']);
});

test('the old name readHoldInput is gone from every .ts file outside tests/', () => {
  expect(mentioning(/\breadHoldInput\b/)).toEqual([]);
});

test('hold.ts says why callers never use the unchecked reader', () => {
  const src = readFileSync('.github/policy/hold.ts', 'utf8');
  expect(src).toContain('export async function readUncheckedHoldInput(get: Get)');
  expect(src).toContain('A superseded run (green, page step skipped, #292) passes through it');
  expect(src).toContain('Callers use readHold() or');
  expect(src).toContain('const input = await readUncheckedHoldInput(get);');
});

test("the status issue's last good line reads 50 successful push runs, as the rollback does", () => {
  const runs = '/actions/workflows/${CHECK_WORKFLOW}/runs?branch=main&event=push&status=success&per_page=50`';
  // #458: status.ts reads it through status-reads.ts.
  expect(readFileSync('.github/agents/status-reads.ts', 'utf8')).toContain(runs);
  expect(readFileSync('.github/agents/production-rollback.ts', 'utf8')).toContain(runs);
  for (const f of ['status.ts', 'status-reads.ts']) expect(readFileSync(`.github/agents/${f}`, 'utf8')).not.toContain('per_page=20');
});
