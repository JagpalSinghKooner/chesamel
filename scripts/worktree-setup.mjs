// Gives a local worktree an install that matches its lockfile (#1038).
//
// Six hiccups (#81, #174, #360, #430, a local window on 7 Dec, #936) were one
// cause: a worktree's `node_modules` linked to the main checkout's, installed
// before `main`'s lockfile added `pagefind`, so `npm run check` and
// Playwright's web server failed. The Project Manager settled it (8 Dec,
// option a): a small setup script every local worktree runs first, which
// installs from the lockfile with `npm ci --os=darwin` when the worktree's
// install doesn't match, never a link to the main checkout's `node_modules`.
//
//   node scripts/worktree-setup.mjs            (in the worktree)
//   node scripts/worktree-setup.mjs <folder>   (from anywhere)
//
// It compares `package-lock.json` with the record npm writes of what it
// installed, `node_modules/.package-lock.json`. A linked `node_modules` is
// taken off first (the link only: the main checkout's install is never
// touched), and a missing or stale install is replaced by `npm ci --os=darwin`
// (the Mac's own `.npmrc` says `os=linux`). A matching install is left as it is.
// Local windows only: GitHub Actions runs `npm ci` itself.

import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync, unlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/** The install command, as the Project Manager settled it. */
export const INSTALL = ['npm', 'ci', '--os=darwin'];

/**
 * Why the install in `node_modules` doesn't match the lockfile, or null when it does.
 * `lock` is `package-lock.json`, `installed` is `node_modules/.package-lock.json`
 * (null when missing), `linked` says `node_modules` is a symbolic link.
 */
export function installProblem({ lock, installed, linked }) {
  if (linked) return 'node_modules is a link (to the main checkout\'s install, which may be older than this lockfile)';
  if (!installed) return 'node_modules has no install record (node_modules/.package-lock.json): never installed here';
  const want = lock?.packages ?? {};
  const have = installed.packages ?? {};
  for (const [path, entry] of Object.entries(want)) {
    if (path === '' || entry.link) continue;
    const got = have[path];
    if (!got) {
      // An optional package for another platform is never installed.
      if (entry.optional) continue;
      return `${path} is missing`;
    }
    if (entry.version && got.version !== entry.version) return `${path} is ${got.version}, the lockfile wants ${entry.version}`;
  }
  return null;
}

/** Reads a worktree's lockfile and install record. */
export function readInstall(dir) {
  const modules = join(dir, 'node_modules');
  const linked = isLink(modules);
  const record = join(modules, '.package-lock.json');
  const installed = !linked && existsSync(record) ? JSON.parse(readFileSync(record, 'utf8')) : null;
  const lock = JSON.parse(readFileSync(join(dir, 'package-lock.json'), 'utf8'));
  return { lock, installed, linked };
}

function isLink(path) {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return false;
  }
}

/**
 * Makes `dir`'s install match its lockfile: takes a linked `node_modules` off
 * and runs the install when anything differs. Returns what it did.
 */
export function setUp(dir, { run = (cmd, cwd) => spawnSync(cmd[0], cmd.slice(1), { cwd, stdio: 'inherit' }).status ?? 1, log = console.log } = {}) {
  const state = readInstall(dir);
  const why = installProblem(state);
  if (!why) {
    log('node_modules matches package-lock.json: nothing to do.');
    return 'kept';
  }
  log(`node_modules doesn't match package-lock.json: ${why}.`);
  if (state.linked) {
    unlinkSync(join(dir, 'node_modules'));
    log('Took the node_modules link off (the linked install is untouched).');
  }
  log(`Running ${INSTALL.join(' ')}.`);
  const code = run(INSTALL, dir);
  if (code !== 0) throw new Error(`${INSTALL.join(' ')} failed (exit ${code}).`);
  const after = installProblem(readInstall(dir));
  if (after) throw new Error(`After ${INSTALL.join(' ')}, node_modules still doesn't match: ${after}.`);
  log('node_modules now matches package-lock.json.');
  return 'installed';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    setUp(resolve(process.argv[2] ?? process.cwd()));
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  }
}
