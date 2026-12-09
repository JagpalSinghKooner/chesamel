// The one type check for windows and Roles (#1040, the Project Manager:
// "one documented type-check command that exits 0 on a clean main").
//
// Plain `npx tsc --noEmit -p .` fails on a clean `main` with 62 `TS2307`
// errors (hiccups #216, #217 and #219): TypeScript can't read an `.astro`
// import, and Astro 7's `astro/client` types no longer declare `*.astro`
// modules, so `astro sync` alone doesn't help. This script:
//
//   1. runs `astro sync`, which writes `.astro/types.d.ts` (`astro:content`
//      and the rest; `tsconfig.json` includes it, git ignores `.astro/`);
//   2. writes `.astro/typecheck/tsconfig.json`, which extends `tsconfig.json`
//      and adds one declaration, `.astro/typecheck/astro-modules.d.ts`, saying
//      an `.astro` import is a component. Both live in `.astro/`, so
//      `astro check` (whose `**/*` never matches a dot folder) never sees them;
//   3. runs `tsc --noEmit -p .astro/typecheck`, each step with no shell,
//
// and exits with the first failing step's code (0 when every step passes):
//
//   node scripts/typecheck.mjs
//
// It checks every `.ts` file `tsconfig.json` includes, not the `.astro` files
// themselves: `npm run check` (`astro check`) stays the Required check.

import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** The checkout: the folder above scripts/. */
const CHECKOUT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Where the check's own config goes, inside the folder git ignores and `astro sync` writes. */
export const CONFIG_DIR = '.astro/typecheck';

/** The one declaration the check adds: an `.astro` import is a component. */
export const ASTRO_MODULES = `// Written by scripts/typecheck.mjs (#1040). Plain tsc can't read .astro files.
declare module '*.astro' {
  const Component: (props: Record<string, any>) => any;
  export default Component;
}
`;

/** The check's config: the repository's own, plus the declaration above. */
export const TSCONFIG = {
  extends: '../../tsconfig.json',
  include: ['../types.d.ts', '../../**/*', 'astro-modules.d.ts'],
  exclude: ['../../dist', '../../playwright-report'],
};

/** Writes the config and the declaration into `<root>/CONFIG_DIR`. Returns 0. */
export function writeConfig(root = CHECKOUT) {
  const dir = join(root, CONFIG_DIR);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'astro-modules.d.ts'), ASTRO_MODULES);
  writeFileSync(join(dir, 'tsconfig.json'), `${JSON.stringify(TSCONFIG, null, 2)}\n`);
  return 0;
}

/** The steps, in order: a name, and either the script node runs with its arguments or a function. */
export const STEPS = [
  { name: 'astro sync', args: ['node_modules/astro/bin/astro.mjs', 'sync'] },
  { name: 'write .astro/typecheck', fn: writeConfig },
  { name: `tsc --noEmit -p ${CONFIG_DIR}`, args: ['node_modules/typescript/bin/tsc', '--noEmit', '-p', CONFIG_DIR] },
];

/**
 * Runs each step in `root` until one fails. Returns the exit code (0 when every
 * step passed) and the name of the step that failed, if any. `run` is
 * spawnSync's shape, so a test can stand in for it.
 */
export function typecheck({ root = CHECKOUT, run = spawnSync, steps = STEPS } = {}) {
  for (const step of steps) {
    let code;
    if (step.fn) {
      try {
        code = step.fn(root);
      } catch (e) {
        console.error(`typecheck: ${e.message}`);
        code = 1;
      }
    } else {
      const r = run(process.execPath, step.args, { cwd: root, stdio: 'inherit' });
      code = r.error ? 127 : (r.status ?? 1);
    }
    if (code !== 0) return { code, failed: step.name };
  }
  return { code: 0, failed: null };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { code, failed } = typecheck();
  console.log(failed ? `typecheck: ${failed} exited ${code}.` : `typecheck: passed (astro sync, then tsc --noEmit -p ${CONFIG_DIR}).`);
  process.exit(code);
}
