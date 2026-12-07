// Copies files inside the checkout, never outside it (#870, the Project
// Manager: "allow file copies and saving build logs inside the checkout only,
// never outside it").
//
// A plain `cp <file> <file>` already runs in a Role, but Claude Code refuses
// `cp` with a flag ("cp with flags requires manual approval"), a glob in a
// write ("Glob patterns are not allowed in write operations") and a path
// outside the session's working directory: five hiccups (#500, #526, #536,
// #540, #587) logged it. This script copies several files, or a folder's
// files, into one folder in a single call:
//
//   node scripts/copy-in-checkout.mjs scripts/measure-live/out/cmp .site-agent/shots/pr-613
//   node scripts/copy-in-checkout.mjs a.png b.png .site-agent/shots/pr-613
//
// The last argument is the destination folder (made if missing). Each other
// argument is a file, copied into it by its name, or a folder, whose files
// (and subfolders) are copied into it, keeping their paths below that folder.
// Every source and the destination must be inside the checkout once resolved
// (symbolic links followed), no path may pass through a `.git` folder, a
// symbolic link inside a source folder is refused, the destination may not
// sit inside a source folder, and no flag is taken. Anything else is refused
// before a single file is copied.

import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** The checkout: the folder above scripts/. */
export const CHECKOUT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** The path of `abs` relative to `root`, or null when it is outside it or passes through a `.git` folder. */
export function inside(root, abs) {
  const rel = relative(root, abs);
  if (rel === '') return '';
  if (rel.startsWith('..') || isAbsolute(rel)) return null;
  if (rel.split(sep).includes('.git')) return null;
  return rel;
}

/** The real path of `abs`, following symbolic links, or of its nearest existing folder with the rest added back. */
function realOrParent(abs) {
  if (existsSync(abs)) return realpathSync(abs);
  const parent = dirname(abs);
  if (parent === abs) return abs;
  return join(realOrParent(parent), basename(abs));
}

/**
 * The copies `args` asks for, as { from, to } absolute paths, or throws a
 * message naming the first problem. Nothing is copied here.
 */
export function planCopies(args, { root = CHECKOUT, cwd = process.cwd() } = {}) {
  const realRoot = realpathSync(root);
  if (args.length < 2) throw new Error('Give one or more files or folders, then the destination folder (#870).');
  const flag = args.find((a) => a.startsWith('-'));
  if (flag) throw new Error(`No flags: ${flag} (#870).`);
  const destArg = args.at(-1);
  const dest = realOrParent(resolve(cwd, destArg));
  if (inside(realRoot, dest) === null) throw new Error(`${destArg} is outside the checkout, or inside a .git folder: refused (#870).`);
  if (existsSync(dest) && !statSync(dest).isDirectory()) throw new Error(`${destArg} is a file: the last argument is the destination folder.`);
  const copies = [];
  for (const arg of args.slice(0, -1)) {
    const abs = resolve(cwd, arg);
    if (!existsSync(abs)) throw new Error(`${arg} isn't there.`);
    const real = realpathSync(abs);
    if (inside(realRoot, real) === null) throw new Error(`${arg} is outside the checkout, or inside a .git folder: refused (#870).`);
    if (statSync(real).isDirectory()) {
      if (inside(real, dest) !== null) throw new Error(`${destArg} is inside ${arg}: refused.`);
      const walk = (dir) => {
        for (const name of readdirSync(dir).sort()) {
          const path = join(dir, name);
          const st = lstatSync(path);
          if (st.isSymbolicLink()) throw new Error(`${relative(cwd, path)} is a symbolic link: refused (#870).`);
          if (name === '.git') throw new Error(`${relative(cwd, path)} is a .git folder: refused (#870).`);
          if (st.isDirectory()) walk(path);
          else if (st.isFile()) copies.push({ from: path, to: join(dest, relative(real, path)) });
        }
      };
      walk(real);
    } else if (statSync(real).isFile()) {
      copies.push({ from: real, to: join(dest, basename(abs)) });
    } else {
      throw new Error(`${arg} is neither a file nor a folder.`);
    }
  }
  const seen = new Set();
  for (const c of copies) {
    if (seen.has(c.to)) throw new Error(`Two sources would both write ${relative(cwd, c.to)}: refused.`);
    seen.add(c.to);
    if (c.from === c.to) throw new Error(`${relative(cwd, c.from)} would be copied onto itself.`);
    // A symbolic link already under the destination could lead a write outside.
    if (inside(realRoot, realOrParent(c.to)) === null) throw new Error(`${relative(cwd, c.to)} leads outside the checkout: refused (#870).`);
  }
  if (copies.length === 0) throw new Error('No file to copy.');
  return copies;
}

/** Makes each copy, printing it. */
export function copyAll(copies, { cwd = process.cwd(), log = console.log } = {}) {
  for (const c of copies) {
    mkdirSync(dirname(c.to), { recursive: true });
    copyFileSync(c.from, c.to);
    log(`${relative(cwd, c.from)} -> ${relative(cwd, c.to)}`);
  }
  log(`Copied ${copies.length} file${copies.length === 1 ? '' : 's'}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    copyAll(planCopies(process.argv.slice(2)));
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  }
}
