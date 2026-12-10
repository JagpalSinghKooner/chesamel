// Runs one allowed command and keeps its whole output in a log file inside
// the checkout (#870, the Project Manager: "allow file copies and saving build
// logs inside the checkout only, never outside it").
//
// A Role may not redirect (`npm run build > /tmp/build.log 2>&1`) or chain
// (#416), so a long command's output was only ever read once, cut short
// (hiccups #536 and #540). This script runs the command with no shell, writes
// its output (standard output and errors, as they come) to
// `.site-agent/logs/<name>.log`, prints the log's path and its last lines, and
// exits with the command's own exit code:
//
//   node scripts/keep-log.mjs build npm run build
//   node scripts/keep-log.mjs inventory npm run inventory
//
// Read the whole log afterwards with the Read or Grep tool. It runs only a
// command a Role may already run on its own (`npm ci --ignore-scripts`, `npm run …`,
// `npm test …`, `npx astro build|check|sync`, `npx playwright …`), so it adds no command, and
// it writes nowhere but `.site-agent/logs/`, which git ignores in a Role run.

import { spawn } from 'node:child_process';
import { createWriteStream, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** The checkout: the folder above scripts/. */
const CHECKOUT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/** Where every log goes, inside the checkout. */
export const LOG_DIR = '.site-agent/logs';
/** How many of the log's last lines are printed. */
export const TAIL_LINES = 30;

/** A log's name: lower-case letters, digits and hyphens, so it never leaves LOG_DIR. */
export const validName = (name) => /^[a-z0-9][a-z0-9-]{0,59}$/.test(String(name ?? ''));

/** True for a command a Role may already run on its own (engine.ts's allow list). */
export function allowedCommand(cmd) {
  const [tool, sub] = cmd;
  // #1161: `npm ci` only as engine.ts allows it, with no package's scripts.
  if (tool === 'npm') return (sub === 'ci' && cmd.length === 3 && cmd[2] === '--ignore-scripts') || sub === 'run' || sub === 'test';
  // #1162: astro's build, check and sync only, as engine.ts's ASTRO_COMMANDS.
  if (tool === 'npx') return (sub === 'astro' && ['build', 'check', 'sync'].includes(cmd[2])) || sub === 'playwright';
  return false;
}

/** The problem with `args` (the log's name, then the command), or null when they can run. */
export function problem(args) {
  const [name, ...cmd] = args;
  if (!validName(name)) return 'Give a log name (lower-case letters, digits and hyphens), then the command (#870).';
  if (!allowedCommand(cmd)) return `Only npm ci, npm run …, npm test …, npx astro build, check or sync, or npx playwright … (#870, #1162), not: ${cmd.join(' ') || 'nothing'}.`;
  return null;
}

/** The last `n` lines of `text`, without a trailing empty one. */
export function tail(text, n = TAIL_LINES) {
  const lines = String(text).replace(/\n$/, '').split('\n');
  return lines.slice(-n).join('\n');
}

/** Runs `cmd`, writing its output to `<root>/<LOG_DIR>/<name>.log`. Resolves to { code, log }. */
export function runLogged(name, cmd, { root = CHECKOUT } = {}) {
  const dir = join(root, LOG_DIR);
  mkdirSync(dir, { recursive: true });
  const log = join(dir, `${name}.log`);
  const out = createWriteStream(log);
  return new Promise((done) => {
    let finished = false;
    const finish = (last, code) => {
      if (finished) return;
      finished = true;
      out.end(last, () => done({ code, log }));
    };
    const child = spawn(cmd[0], cmd.slice(1), { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.pipe(out, { end: false });
    child.stderr.pipe(out, { end: false });
    child.on('error', (e) => finish(`keep-log: ${cmd[0]} could not run: ${e.message}\n`, 127));
    child.on('close', (code, signal) => finish(signal ? `keep-log: stopped by ${signal}\n` : '', code ?? 1));
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const why = problem(args);
  if (why) {
    console.error(why);
    process.exit(1);
  }
  const [name, ...cmd] = args;
  const { code, log } = await runLogged(name, cmd);
  const text = readFileSync(log, 'utf8');
  const lines = text ? text.replace(/\n$/, '').split('\n').length : 0;
  console.log(`${cmd.join(' ')} exited ${code}. Whole output (${lines} lines): ${join(LOG_DIR, `${name}.log`)}. Last ${Math.min(lines, TAIL_LINES)} lines:`);
  console.log(tail(text));
  process.exit(code);
}
