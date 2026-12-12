import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parse } from 'yaml';
import { LOCKFILES, lockfileProblems } from '../.github/agents/lockfile-rules.ts';

// #1173 (ADR-0019 decision 4): every package a lockfile installs comes from
// the npm registry, checked by a sha512 hash, so a lockfile edit can't point
// an install at another server, a git repository or a local folder, or
// weaken its hash. CI runs .github/agents/lockfile-check.ts before `npm ci`.

const REG = 'https://registry.npmjs.org';
const SHA = 'sha512-' + 'a'.repeat(86) + '==';
const lock = (packages: Record<string, unknown>) => ({ name: 'x', lockfileVersion: 3, requires: true, packages: { '': { name: 'x' }, ...packages } });

test.describe('lockfileProblems', () => {
  test('a registry URL with a sha512 hash passes, scoped and nested too', () => {
    expect(
      lockfileProblems(
        lock({
          'node_modules/astro': { version: '7.4.13', resolved: `${REG}/astro/-/astro-7.4.13.tgz`, integrity: SHA },
          'node_modules/@types/node': { version: '24.1.0', resolved: `${REG}/@types/node/-/node-24.1.0.tgz`, integrity: SHA },
          'node_modules/a/node_modules/b': { version: '1.0.0', resolved: `${REG}/b/-/b-1.0.0.tgz`, integrity: SHA },
        }),
      ),
    ).toEqual([]);
  });

  test('an alias is checked against the package it really installs', () => {
    expect(lockfileProblems(lock({ 'node_modules/alias': { name: 'real', version: '1.0.0', resolved: `${REG}/real/-/real-1.0.0.tgz`, integrity: SHA } }))).toEqual([]);
  });

  test('a package bundled inside another needs no URL of its own', () => {
    expect(lockfileProblems(lock({ 'node_modules/a/node_modules/b': { version: '1.0.0', inBundle: true } }))).toEqual([]);
  });

  test('another server, plain http, a git URL or a tarball path fails', () => {
    const problems = lockfileProblems(
      lock({
        'node_modules/a': { version: '1.0.0', resolved: 'https://evil.example/a/-/a-1.0.0.tgz', integrity: SHA },
        'node_modules/b': { version: '1.0.0', resolved: 'http://registry.npmjs.org/b/-/b-1.0.0.tgz', integrity: SHA },
        'node_modules/c': { version: '1.0.0', resolved: 'git+ssh://git@github.com/x/c.git#abc', integrity: SHA },
        'node_modules/d': { version: '1.0.0', resolved: 'file:../d.tgz', integrity: SHA },
      }),
    );
    expect(problems.map((p) => p.split(':')[0])).toEqual(['node_modules/a', 'node_modules/b', 'node_modules/c', 'node_modules/d']);
  });

  test('a registry URL for another package fails', () => {
    expect(lockfileProblems(lock({ 'node_modules/left-pad': { version: '1.0.0', resolved: `${REG}/evil/-/evil-1.0.0.tgz`, integrity: SHA } }))).toEqual([
      `node_modules/left-pad: resolved ${REG}/evil/-/evil-1.0.0.tgz is not left-pad on ${REG}`,
    ]);
  });

  test('a sha1 hash or none fails', () => {
    expect(
      lockfileProblems(
        lock({
          'node_modules/a': { version: '1.0.0', resolved: `${REG}/a/-/a-1.0.0.tgz`, integrity: 'sha1-abc=' },
          'node_modules/b': { version: '1.0.0', resolved: `${REG}/b/-/b-1.0.0.tgz` },
        }),
      ),
    ).toEqual(['node_modules/a: integrity is not a sha512 hash', 'node_modules/b: integrity is not a sha512 hash']);
  });

  test('a link, or a package with no URL, fails', () => {
    expect(
      lockfileProblems(lock({ 'node_modules/a': { resolved: 'packages/a', link: true }, 'node_modules/b': { version: '1.0.0', integrity: SHA } })).map((p) => p.split(':')[0]),
    ).toEqual(['node_modules/a', 'node_modules/b']);
  });

  test('a workspace folder entry fails', () => {
    expect(lockfileProblems(lock({ 'packages/a': { name: 'a', version: '1.0.0' } }))).toEqual(['packages/a: not a package under node_modules']);
  });

  test('an old lockfile, or one that is not a lockfile, fails', () => {
    expect(lockfileProblems({ lockfileVersion: 1, dependencies: {} })).toEqual(['lockfileVersion 1: only 2 or 3 list every package']);
    expect(lockfileProblems('nope')).toEqual(['not a lockfile']);
  });
});

test('the lockfiles on this branch pass (#1173)', () => {
  expect(LOCKFILES).toContain('package-lock.json');
  for (const file of LOCKFILES.filter((f) => existsSync(f))) {
    expect(lockfileProblems(JSON.parse(readFileSync(file, 'utf8'))), file).toEqual([]);
  }
});

test('lockfile-check.ts loads, passes this branch and fails a bad lockfile, naming the package (#1173)', () => {
  const ok = spawnSync(process.execPath, [resolve('.github/agents/lockfile-check.ts')], { encoding: 'utf8' });
  expect(ok.status, ok.stderr).toBe(0);
  expect(ok.stdout).toContain('package-lock.json: every package is from the npm registry with a sha512 hash.');

  const dir = mkdtempSync(join(tmpdir(), 'lockfile-check-'));
  try {
    writeFileSync(join(dir, 'package-lock.json'), JSON.stringify(lock({ 'node_modules/a': { version: '1.0.0', resolved: 'https://evil.example/a.tgz', integrity: SHA } })));
    const bad = spawnSync(process.execPath, [resolve('.github/agents/lockfile-check.ts')], { encoding: 'utf8', cwd: dir });
    expect(bad.status).toBe(1);
    expect(bad.stdout).toContain('::error file=package-lock.json::node_modules/a: resolved https://evil.example/a.tgz is not a on https://registry.npmjs.org');

    rmSync(join(dir, 'package-lock.json'));
    const missing = spawnSync(process.execPath, [resolve('.github/agents/lockfile-check.ts')], { encoding: 'utf8', cwd: dir });
    expect(missing.status).toBe(1);
    expect(missing.stdout).toContain("::error::package-lock.json is missing");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("CI checks the lockfile in shard 1 before it installs, with main's copy of the check (#1173)", () => {
  const steps: { name?: string; run?: string; if?: string }[] = parse(readFileSync('.github/workflows/ci.yml', 'utf8')).jobs.shard.steps;
  const check = steps.findIndex((s) => s.name === 'The lockfile installs only from the npm registry (#1173)');
  expect(check).toBeGreaterThanOrEqual(0);
  expect(steps[check].if).toBe('matrix.shard == 1');
  expect(steps[check].run).toContain('.main-rules/.github/agents/lockfile-check.ts');
  expect(steps[check].run).toContain('node .github/agents/lockfile-check.ts');
  const install = steps.findIndex((s) => s.run === 'npm ci');
  const cleanup = steps.findIndex((s) => s.run?.includes('rm -rf .main-rules'));
  expect(check).toBeLessThan(cleanup);
  expect(check).toBeLessThan(install);
});
