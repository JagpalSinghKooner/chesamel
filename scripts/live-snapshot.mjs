#!/usr/bin/env node
// Refreshes the saved copy of live (#1122), from the Mac, which live's bot
// check doesn't block. A local window runs it; see docs/agents/local-windows.md.
// The Designer's workflow also runs it on a runner that reached live (#1126).
//
//   node scripts/live-snapshot.mjs                  every page in tests/pages.ts
//   node scripts/live-snapshot.mjs /who-we-are/     only those pages; the rest stay as saved
//
// For each page it runs text.mjs, measure.mjs, colours.mjs and shots.mjs on
// live (never the copy: LIVE_SNAPSHOT_OFF), at the widths in
// scripts/measure-live/snapshot.mjs, then commits them, with each page's
// capture date in snapshot.json, on top of the `live-snapshot` branch, and
// pushes it as chesamel-bot (a token from scripts/bot-token.mjs, through an
// x-access-token address, never the Keychain's own login). The push is a
// fast-forward, never forced; the commit carries [CF-Pages-Skip], so
// Cloudflare builds no Preview of it. The checkout's files and branch are left
// alone: it works in a temporary index and a folder under
// scripts/measure-live/out/ (ignored by git).
//
// A page that fails (live's bot check on the Mac too, or a script error)
// keeps its earlier saved copy and is named at the end; the others are still
// pushed, and the script exits 1.
//
// A runner that reached live refreshes the pages its run read (#1126):
//
//   node scripts/live-snapshot.mjs --pages-from=<note> --older-than=7 [--plan]
//
// <note> is the measure-live scripts' note of the pages they read from live
// itself (READ_LOG in scripts/measure-live/snapshot.mjs). Only pages in
// tests/pages.ts, each once, and only those the copy lacks or saved more
// than --older-than days ago; nothing noted is nothing to do, never every
// page. It re-reads them itself, so a model's files never reach the copy.
// --plan prints the pages due, space-separated, and reads nothing, so the job
// installs the browser only when one is. On a runner it pushes with the
// token its job minted (LIVE_SNAPSHOT_TOKEN), and the commit names the run.
//
// Parity phase only: removed with the saved copy once Roles compare against
// production (#21, #178), as scripts/measure-live/snapshot.mjs says.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parse } from './measure-live/args.mjs';
import { KINDS, MANIFEST, MEASURE_WIDTHS, SHOT_WIDTHS, SNAPSHOT_BRANCH, isReading } from './measure-live/snapshot.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'scripts/measure-live/out');
const REPO = 'JagpalSinghKooner/chesamel';
const TAG = 'snapshot';

export const BOT = {
  name: 'chesamel-bot[bot]',
  email: '362847753+chesamel-bot[bot]@users.noreply.github.com',
};

/** Every page in tests/pages.ts, read from its text (it is TypeScript). */
export function pagesFrom(text) {
  const list = text.match(/export const pages = \[([\s\S]*?)\];/)?.[1];
  if (!list) throw new Error('tests/pages.ts has no `export const pages = [...]`.');
  const code = list
    .split('\n')
    .filter((l) => !l.trim().startsWith('//'))
    .join('\n');
  return [...code.matchAll(/'([^']*)'/g)].map((m) => m[1]);
}

/** The four commands that read one page from live, each [script, ...args]. */
export function captureCommands(path) {
  return [
    ['text.mjs', `--tag=${TAG}`, path],
    ['measure.mjs', `--tag=${TAG}`, `--widths=${MEASURE_WIDTHS.join(',')}`, path],
    ['colours.mjs', `--tag=${TAG}`, `--widths=${SHOT_WIDTHS.join(',')}`, path],
    ['shots.mjs', `--tag=${TAG}`, `--widths=${SHOT_WIDTHS.join(',')}`, path],
  ];
}

/** Where each script writes its output for TAG, by kind. */
export const outputDirs = (out = OUT) => ({
  text: join(out, 'text', TAG),
  measure: join(out, TAG),
  colours: join(out, 'colours', TAG),
  shots: join(out, 'shots', TAG),
});

/** The readings of `path` the scripts wrote, as copy paths (`text/x.txt`, …) mapped to where they are now. */
export function readingsOf(path, dirs) {
  const found = new Map();
  for (const kind of KINDS) {
    if (!fs.existsSync(dirs[kind])) continue;
    for (const f of fs.readdirSync(dirs[kind])) {
      const rel = `${kind}/${f}`;
      const widths = kind === 'text' ? [null] : kind === 'measure' ? MEASURE_WIDTHS : SHOT_WIDTHS;
      if (widths.some((w) => isReading(rel, kind, path, w))) found.set(rel, join(dirs[kind], f));
    }
  }
  return found;
}

/** Whether a page's readings are whole: text, every measure width, and colours and shots at every shot width. */
export function complete(path, rels) {
  const has = (kind, w) => rels.some((r) => isReading(r, kind, path, w));
  return has('text', null) && MEASURE_WIDTHS.every((w) => has('measure', w)) && SHOT_WIDTHS.every((w) => has('colours', w) && has('shots', w));
}

/**
 * The new manifest: the old one's pages (only those still listed, when every
 * page was asked for), with each refreshed page's entry replaced.
 */
export function nextManifest(old, refreshed, { all, listed }) {
  const pages = {};
  for (const [p, entry] of Object.entries(old?.pages ?? {})) if (!all || listed.includes(p)) pages[p] = entry;
  for (const [p, entry] of Object.entries(refreshed)) pages[p] = entry;
  const sorted = Object.fromEntries(Object.keys(pages).sort().map((p) => [p, pages[p]]));
  return {
    about: 'The saved copy of live chesamel.com (#1122), read by scripts/measure-live/ when live\'s bot check blocks a runner. Refreshed from the Mac with node scripts/live-snapshot.mjs, and by a Designer run that reached live, for the pages it read (#1126). Parity phase only.',
    pages: sorted,
  };
}

/**
 * The pages a runner's refresh reads (#1126), from the measure-live scripts'
 * note of the pages a run read from live (`read`, one path a line): each once,
 * only those in tests/pages.ts (`dropped` names the rest), and with
 * `olderThanDays`, only those the copy lacks or holds from longer ago
 * (`fresh` names the rest). Nothing read is nothing to do, never every page.
 */
export function pagesToRefresh({ read, listed, manifest, olderThanDays, now = Date.now() }) {
  const seen = [...new Set(String(read ?? '').split('\n').map((l) => l.trim()).filter(Boolean))];
  const dropped = seen.filter((p) => !listed.includes(p));
  const fresh = [];
  const pages = [];
  for (const p of seen.filter((s) => listed.includes(s))) {
    const at = Date.parse(manifest?.pages?.[p]?.captured ?? '');
    if (olderThanDays != null && Number.isFinite(at) && now - at < olderThanDays * 86_400_000) fresh.push(p);
    else pages.push(p);
  }
  return { pages, dropped, fresh };
}

/** --older-than=<days>: whole days from 1, or null when not given. */
export function olderThanFrom(options) {
  if (options['older-than'] === undefined) return null;
  const v = String(options['older-than']);
  if (!/^[1-9]\d*$/.test(v)) throw new Error(`Bad --older-than ${JSON.stringify(options['older-than'])}: give whole days, for example --older-than=7.`);
  return Number(v);
}

/** A token never reaches the screen, even in git's own error. */
export const redact = (text) => text.replace(/x-access-token:[^@\s]+@/g, 'x-access-token:***@');

// git, from `cwd` (the checkout, or the stage for a command whose `.` is the stage).
const git = (args, opts = {}) => {
  const r = spawnSync('git', args, { cwd: ROOT, encoding: 'utf8', ...opts });
  if (r.status !== 0 && !opts.allowFail) throw new Error(redact(`git ${args.join(' ')} failed: ${(r.stderr || r.stdout).trim()}`));
  return r;
};

/** The address the copy is read and pushed through: LIVE_SNAPSHOT_REMOTE (the tests' local repository) or GitHub. */
const remote = (env) => env.LIVE_SNAPSHOT_REMOTE || `https://github.com/${REPO}.git`;

/**
 * chesamel-bot's push address: on a runner, the token its job minted
 * (LIVE_SNAPSHOT_TOKEN, #1126); on the Mac, a fresh token from bot-token.mjs,
 * never the Keychain's own login.
 */
export function pushUrl(env) {
  if (env.LIVE_SNAPSHOT_REMOTE) return env.LIVE_SNAPSHOT_REMOTE;
  if (env.LIVE_SNAPSHOT_TOKEN) return `https://x-access-token:${env.LIVE_SNAPSHOT_TOKEN}@github.com/${REPO}.git`;
  const r = spawnSync('node', [join(ROOT, 'scripts/bot-token.mjs')], { encoding: 'utf8' });
  const token = r.stdout.trim();
  if (r.status !== 0 || !token) throw new Error("Couldn't mint chesamel-bot's token (node scripts/bot-token.mjs), so nothing was pushed.");
  return `https://x-access-token:${token}@github.com/${REPO}.git`;
}

export async function main(argv = process.argv.slice(2), env = process.env) {
  const { paths: asked, options } = parse(argv, env, ['pages-from', 'older-than', 'plan']);
  const fromRun = typeof options['pages-from'] === 'string';
  if (options['pages-from'] === true) throw new Error('Bad --pages-from: give the file, as --pages-from=scripts/measure-live/out/read-live.txt.');
  if (fromRun && asked.length) throw new Error('Give pages on the command line or --pages-from, not both.');
  const olderThan = olderThanFrom(options);
  if ((olderThan != null || options.plan) && !fromRun) throw new Error('--older-than and --plan go with --pages-from.');
  // LIVE_SNAPSHOT_PAGES stands in for tests/pages.ts in the tests.
  const listed = pagesFrom(fs.readFileSync(env.LIVE_SNAPSHOT_PAGES || join(ROOT, 'tests/pages.ts'), 'utf8'));

  // The branch as it is, if it exists yet. A public read: no token, no API call.
  const fetched = git(['fetch', '--quiet', remote(env), `refs/heads/${SNAPSHOT_BRANCH}`], { allowFail: true });
  const parent = fetched.status === 0 ? git(['rev-parse', 'FETCH_HEAD']).stdout.trim() : null;
  const old = parent ? JSON.parse(git(['show', `${parent}:${MANIFEST}`]).stdout) : null;

  let all = false;
  let paths;
  if (fromRun) {
    // #1126: a runner's refresh, of the listed pages its run read from live.
    const read = fs.existsSync(options['pages-from']) ? fs.readFileSync(options['pages-from'], 'utf8') : '';
    const due = pagesToRefresh({ read, listed, manifest: old, olderThanDays: olderThan });
    for (const p of due.dropped) console.error(`${p} isn't in tests/pages.ts, so it isn't saved.`);
    if (due.fresh.length) console.error(`Saved less than ${olderThan} day${olderThan === 1 ? '' : 's'} ago, so left as it is: ${due.fresh.join(' ')}`);
    paths = due.pages;
  } else {
    all = asked.length === 0;
    paths = all ? listed : asked;
  }
  if (options.plan) {
    console.log(paths.join(' '));
    return 0;
  }
  if (!paths.length) {
    console.log('Nothing to refresh: no page is due.');
    return 0;
  }

  const work = join(OUT, 'live-snapshot');
  const stage = join(work, 'stage');
  const index = join(work, 'index');
  fs.rmSync(work, { recursive: true, force: true });
  fs.mkdirSync(stage, { recursive: true });
  const gitEnv = { ...process.env, GIT_INDEX_FILE: index };
  if (parent) git(['--work-tree', stage, 'checkout', parent, '--', '.'], { env: gitEnv, cwd: stage });

  const dirs = outputDirs();
  const refreshed = {};
  const failed = [];
  for (const path of paths) {
    for (const d of Object.values(dirs)) fs.rmSync(d, { recursive: true, force: true });
    let ok = true;
    for (const [script, ...args] of captureCommands(path)) {
      const r = spawnSync('node', [join(ROOT, 'scripts/measure-live', script), ...args], {
        cwd: ROOT,
        encoding: 'utf8',
        env: { ...env, LIVE_SNAPSHOT_OFF: '1' },
        stdio: ['ignore', 'ignore', 'pipe'],
      });
      if (r.status !== 0) {
        ok = false;
        console.error(`${path}: ${script} failed: ${(r.stderr || '').trim().split('\n').pop()}`);
        break;
      }
    }
    const found = readingsOf(path, dirs);
    if (!ok || !complete(path, [...found.keys()])) {
      failed.push(path);
      continue;
    }
    // Only now drop the page's earlier files, so a failure keeps them.
    for (const f of old?.pages?.[path]?.files ?? []) fs.rmSync(join(stage, f), { force: true });
    for (const [rel, from] of found) {
      fs.mkdirSync(dirname(join(stage, rel)), { recursive: true });
      fs.copyFileSync(from, join(stage, rel));
    }
    refreshed[path] = { captured: new Date().toISOString(), files: [...found.keys()].sort() };
    console.log(`${path}: ${found.size} files`);
  }

  const manifest = nextManifest(old, refreshed, { all, listed });
  // A page no longer in tests/pages.ts loses its files too, when every page was asked for.
  for (const [p, entry] of Object.entries(old?.pages ?? {})) {
    if (!(p in manifest.pages)) for (const f of entry.files) fs.rmSync(join(stage, f), { force: true });
  }
  fs.writeFileSync(join(stage, MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`);

  if (!Object.keys(refreshed).length) {
    console.error(`No page was read from live, so nothing was pushed. Failed: ${failed.join(' ')}`);
    return 1;
  }

  git(['--work-tree', stage, 'add', '-A', '-f', '.'], { env: gitEnv, cwd: stage });
  const tree = git(['write-tree'], { env: gitEnv }).stdout.trim();
  const n = Object.keys(refreshed).length;
  const message = `Saved copy of live: ${n} page${n === 1 ? '' : 's'} read on ${new Date().toISOString().slice(0, 10)} (#1122) [CF-Pages-Skip]`;
  const who = { GIT_AUTHOR_NAME: BOT.name, GIT_AUTHOR_EMAIL: BOT.email, GIT_COMMITTER_NAME: BOT.name, GIT_COMMITTER_EMAIL: BOT.email };
  // A runner's refresh names its run (#1126); the Mac's names nothing more.
  const run = env.GITHUB_RUN_ID ? ['-m', `Read on a runner: ${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`] : [];
  const commit = git(['commit-tree', tree, ...(parent ? ['-p', parent] : []), '-m', message, ...run], { env: { ...gitEnv, ...who } }).stdout.trim();
  // A fast-forward only: a push that isn't one is refused, never forced.
  git(['push', '--quiet', pushUrl(env), `${commit}:refs/heads/${SNAPSHOT_BRANCH}`]);
  console.log(`Pushed ${commit.slice(0, 7)} to ${SNAPSHOT_BRANCH}: ${n} page${n === 1 ? '' : 's'} refreshed.`);
  fs.rmSync(work, { recursive: true, force: true });

  if (failed.length) {
    console.error(`Kept the earlier saved copy (or none) for ${failed.length} page${failed.length === 1 ? '' : 's'} that couldn't be read: ${failed.join(' ')}`);
    return 1;
  }
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then(
    (code) => process.exit(code),
    (e) => {
      console.error(e.message);
      process.exit(1);
    },
  );
}
