import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { contentWriterTools, developerTools, harnessDeveloperTools, seoSpecialistTools, TYPECHECK_TOOL } from '../.github/agents/engine';
import { ASTRO_MODULES, CONFIG_DIR, STEPS, TSCONFIG, typecheck, writeConfig } from '../scripts/typecheck.mjs';

// #1040: plain `npx tsc --noEmit -p .` fails on a clean main with 62 TS2307
// errors for `.astro` imports (hiccups #216, #217, #219). The Project Manager
// settled one documented type-check command that exits 0 on a clean main,
// named in docs/agents/local-windows.md and the Roles' run rules, with a test
// that it passes on main.

const COMMAND = '`node scripts/typecheck.mjs`';

test('the type check exits 0 on this checkout (#1040)', () => {
  test.setTimeout(300_000);
  const r = spawnSync(process.execPath, ['scripts/typecheck.mjs'], { encoding: 'utf8' });
  expect(r.status, `${r.stdout}\n${r.stderr}`).toBe(0);
  expect(r.stdout).toContain('typecheck: passed');
});

test('astro sync, then the .astro declaration, then tsc on a config extending tsconfig.json', () => {
  expect(STEPS.map((s) => s.name)).toEqual(['astro sync', 'write .astro/typecheck', 'tsc --noEmit -p .astro/typecheck']);
  expect(STEPS[2].args).toEqual(['node_modules/typescript/bin/tsc', '--noEmit', '-p', '.astro/typecheck']);
  // Inside .astro/, which git ignores and astro check's `**/*` never matches.
  expect(CONFIG_DIR).toBe('.astro/typecheck');
  expect(readFileSync('.gitignore', 'utf8')).toMatch(/^\.astro\/$/m);
  expect(TSCONFIG.extends).toBe('../../tsconfig.json');
  expect(TSCONFIG.include).toEqual(['../types.d.ts', '../../**/*', 'astro-modules.d.ts']);
  expect(ASTRO_MODULES).toContain("declare module '*.astro'");
});

test('writeConfig writes the config and the declaration into the folder', () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'typecheck-')));
  try {
    expect(writeConfig(root)).toBe(0);
    expect(JSON.parse(readFileSync(join(root, CONFIG_DIR, 'tsconfig.json'), 'utf8'))).toEqual(TSCONFIG);
    expect(readFileSync(join(root, CONFIG_DIR, 'astro-modules.d.ts'), 'utf8')).toBe(ASTRO_MODULES);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('the first failing step stops the check and its code is passed on', () => {
  const ran: string[] = [];
  const steps = [
    { name: 'one', args: ['one'] },
    { name: 'two', fn: () => (ran.push('two'), 0) },
    { name: 'three', args: ['three'] },
  ];
  const fake = (codes: (number | null)[], error = false) => (_: string, args: string[]) => {
    ran.push(args[0]);
    const status = codes.length ? codes.shift() : 0;
    return { status, error: error ? new Error('missing') : undefined };
  };
  const check = (run: unknown, s: unknown[] = steps) => typecheck({ root: '.', run: run as never, steps: s as never });
  expect(check(fake([0, 0]))).toEqual({ code: 0, failed: null });
  expect(ran).toEqual(['one', 'two', 'three']);
  ran.length = 0;
  expect(check(fake([2, 0]))).toEqual({ code: 2, failed: 'one' });
  expect(ran).toEqual(['one']);
  expect(check(fake([0, 2]))).toEqual({ code: 2, failed: 'three' });
  expect(check(fake([null])).code).toBe(1);
  expect(check(fake([null], true)).code).toBe(127);
  const throws = [{ name: 'boom', fn: () => { throw new Error('no disk'); } }];
  expect(check(fake([]), throws)).toEqual({ code: 1, failed: 'boom' });
});

/** Claude Code's `Bash(<prefix>:*)` rule: the command is the prefix, or the prefix and a space. */
function permits(rules: string[], command: string): boolean {
  return rules.some((r) => {
    const m = r.match(/^Bash\((.+?)(:\*)?\)$/);
    if (!m) return false;
    return m[2] ? command === m[1] || command.startsWith(`${m[1]} `) : command === m[1];
  });
}

test('every builder Role may run the type check, and nothing past it', () => {
  expect(TYPECHECK_TOOL).toBe('Bash(node scripts/typecheck.mjs)');
  for (const tools of [developerTools(1040), contentWriterTools(1040), seoSpecialistTools(1040), harnessDeveloperTools(1040)]) {
    const ok = (c: string) => permits(tools.allowed, c) && !permits(tools.banned, c);
    expect(ok('node scripts/typecheck.mjs')).toBe(true);
    expect(ok('node scripts/typecheck.mjs --x')).toBe(false);
    expect(ok('node scripts/typecheck.mjsx')).toBe(false);
  }
});

test('local windows and every builder Role’s run rules name the one command', () => {
  for (const f of ['docs/agents/local-windows.md', ...['developer', 'content-writer', 'seo-specialist', 'harness-developer'].map((r) => `.github/agents/run-${r}.md`)]) {
    const text = readFileSync(f, 'utf8');
    expect(text, f).toContain(COMMAND);
    expect(text, f).toContain('(#1040)');
  }
});
