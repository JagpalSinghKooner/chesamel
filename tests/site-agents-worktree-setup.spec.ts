import { test, expect } from '@playwright/test';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { INSTALL, installProblem, readInstall, setUp } from '../scripts/worktree-setup.mjs';

// #1038: six hiccups were one cause, a worktree's node_modules linked to the
// main checkout's, older than main's lockfile (no pagefind). The Project
// Manager settled option a: a setup script every local worktree runs first,
// installing with `npm ci --os=darwin` when the install doesn't match, never
// a link to the main checkout's node_modules.

const LOCK = {
  lockfileVersion: 3,
  packages: {
    '': { name: 'chesamel' },
    'node_modules/astro': { version: '7.4.13' },
    'node_modules/pagefind': { version: '1.6.0' },
    'node_modules/@pagefind/linux-x64': { version: '1.6.0', optional: true },
    'node_modules/local-thing': { resolved: 'packages/local-thing', link: true },
  },
};
const INSTALLED = {
  lockfileVersion: 3,
  packages: {
    'node_modules/astro': { version: '7.4.13' },
    'node_modules/pagefind': { version: '1.6.0' },
  },
};

test('the install command is the settled one', () => {
  expect(INSTALL).toEqual(['npm', 'ci', '--os=darwin']);
});

test('a matching install is fine; another platform\'s optional package and a link entry are skipped', () => {
  expect(installProblem({ lock: LOCK, installed: INSTALLED, linked: false })).toBeNull();
});

test('a missing package (the pagefind hiccups) is a mismatch', () => {
  const installed = { packages: { 'node_modules/astro': { version: '7.4.13' } } };
  expect(installProblem({ lock: LOCK, installed, linked: false })).toBe('node_modules/pagefind is missing');
});

test('a different version is a mismatch', () => {
  const installed = { packages: { ...INSTALLED.packages, 'node_modules/astro': { version: '7.0.0' } } };
  expect(installProblem({ lock: LOCK, installed, linked: false })).toBe('node_modules/astro is 7.0.0, the lockfile wants 7.4.13');
});

test('no install record, or a linked node_modules, is a mismatch even when the linked install matches', () => {
  expect(installProblem({ lock: LOCK, installed: null, linked: false })).toMatch(/no install record/);
  expect(installProblem({ lock: LOCK, installed: INSTALLED, linked: true })).toMatch(/is a link/);
});

/** A fake main checkout and worktree in the temp folder. */
function sandbox() {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'worktree-setup-')));
  const main = join(base, 'main');
  const tree = join(base, 'tree');
  for (const dir of [main, tree]) {
    mkdirSync(join(dir, 'node_modules'), { recursive: true });
    writeFileSync(join(dir, 'package-lock.json'), JSON.stringify(LOCK));
  }
  rmSync(join(tree, 'node_modules'), { recursive: true });
  // The main checkout's install predates pagefind.
  writeFileSync(join(main, 'node_modules', '.package-lock.json'), JSON.stringify({ packages: { 'node_modules/astro': { version: '7.4.13' } } }));
  writeFileSync(join(main, 'node_modules', 'keep.txt'), 'main checkout install');
  return { base, main, tree, done: () => rmSync(base, { recursive: true, force: true }) };
}

/** A stand-in for npm ci: writes a matching install record. */
function fakeInstall(calls: string[][]) {
  return (cmd: string[], cwd: string) => {
    calls.push(cmd);
    mkdirSync(join(cwd, 'node_modules'), { recursive: true });
    writeFileSync(join(cwd, 'node_modules', '.package-lock.json'), JSON.stringify(INSTALLED));
    return 0;
  };
}

test('a linked node_modules is taken off, never deleted through, and the worktree gets its own install', () => {
  const s = sandbox();
  try {
    symlinkSync(join(s.main, 'node_modules'), join(s.tree, 'node_modules'), 'dir');
    const calls: string[][] = [];
    expect(setUp(s.tree, { run: fakeInstall(calls), log: () => {} })).toBe('installed');
    expect(calls).toEqual([INSTALL]);
    expect(lstatSync(join(s.tree, 'node_modules')).isSymbolicLink()).toBe(false);
    expect(readFileSync(join(s.main, 'node_modules', 'keep.txt'), 'utf8')).toBe('main checkout install');
    expect(installProblem(readInstall(s.tree))).toBeNull();
  } finally {
    s.done();
  }
});

test('a missing install is installed; a matching one is kept without running npm', () => {
  const s = sandbox();
  try {
    const calls: string[][] = [];
    expect(setUp(s.tree, { run: fakeInstall(calls), log: () => {} })).toBe('installed');
    expect(setUp(s.tree, { run: fakeInstall(calls), log: () => {} })).toBe('kept');
    expect(calls).toEqual([INSTALL]);
  } finally {
    s.done();
  }
});

test('a failed install, or one that still doesn\'t match, fails loudly', () => {
  const s = sandbox();
  try {
    expect(() => setUp(s.tree, { run: () => 1, log: () => {} })).toThrow('npm ci --os=darwin failed (exit 1).');
    expect(() => setUp(s.tree, { run: () => 0, log: () => {} })).toThrow(/still doesn't match/);
  } finally {
    s.done();
  }
});

test('this checkout\'s own install matches its lockfile', () => {
  test.skip(!existsSync(join(process.cwd(), 'node_modules', '.package-lock.json')), 'no install record here');
  expect(installProblem(readInstall(process.cwd()))).toBeNull();
});

test('the local-window docs tell every worktree to run the script first, never to link node_modules', () => {
  const doc = readFileSync('docs/agents/local-windows.md', 'utf8');
  expect(doc).toContain('node scripts/worktree-setup.mjs');
  expect(doc).toMatch(/never link[^.]*node_modules/i);
});
