// The saved copy of live, for when live's bot check blocks a runner (#1122).
// Not a script of its own: text.mjs, measure.mjs, colours.mjs and shots.mjs
// import it, and scripts/live-snapshot.mjs (run from the Mac, and on a runner
// that reached live, #1126) writes the copy.
//
// Live chesamel.com's bot check still blocks GitHub's runners for long spells,
// past #557's retries, while the Project Manager's Mac reads the same pages at
// once. So the Mac saves what these scripts read from live, for every page in
// tests/pages.ts, on the never-merged `live-snapshot` branch (outside the site
// build, so `main` doesn't grow), each page with its capture date. When a
// script still meets the bot check after its retries, it copies the page's
// saved readings into the same output folder it would have written, says so
// with the copy's date, and the run carries on. A bot check is never a reason
// to stop.
//
// A runner that reaches live refreshes the copy of the pages it read (#1126):
// each script notes them in READ_LOG, and role-designer.yml's live-snapshot
// job re-reads them with scripts/live-snapshot.mjs --pages-from.
//
// Parity phase only (the Project Manager, 9 Dec 2026): once the site has moved
// to the new build (#21, the DNS switch) and Roles compare against production
// (#178), this file, scripts/live-snapshot.mjs, the `live-snapshot` branch,
// role-designer.yml's live-snapshot job and the run rules' "saved copy"
// paragraphs are removed.
//
// Layout of the branch:
//   snapshot.json                      which files each page has, and when it was captured
//   text/<page>.txt                    text.mjs (1440px)
//   measure/<page>_<width>.txt         measure.mjs, at MEASURE_WIDTHS
//   colours/<page>_<width>.txt         colours.mjs, at SHOT_WIDTHS
//   shots/<page>_<width>_<n>.png       shots.mjs, at SHOT_WIDTHS
// motion.mjs and click.mjs aren't saved: hovers and clicks need live itself.

import fs from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LIVE } from './args.mjs';
import { BotCheckError, openPage } from './load.mjs';

export const SNAPSHOT_BRANCH = 'live-snapshot';
export const SNAPSHOT_RAW = `https://raw.githubusercontent.com/JagpalSinghKooner/chesamel/${SNAPSHOT_BRANCH}`;
export const MANIFEST = 'snapshot.json';
/** measure.mjs's widths in the copy: the two defaults and Tailwind's breakpoints. */
export const MEASURE_WIDTHS = [390, 640, 768, 1024, 1280, 1440];
/** shots.mjs's and colours.mjs's widths in the copy: their defaults. */
export const SHOT_WIDTHS = [390, 1440];
/** The kinds of reading the copy holds, by the script that makes them. */
export const KINDS = ['text', 'measure', 'colours', 'shots'];

/**
 * Where a script notes each page it read from live itself (#1126): one path a
 * line, in the ignored output folder. A runner's job with no model reads it
 * after the run and refreshes the copy of those pages (scripts/live-snapshot.mjs
 * --pages-from), re-reading them itself, so the copy never holds a reading a
 * model's run wrote. LIVE_READ_LOG moves it, for the tests.
 */
export const READ_LOG = fileURLToPath(new URL('./out/read-live.txt', import.meta.url));

/** Notes that `path` was read from live itself. Never fails a measurement. */
export function noteRead(path, env = process.env) {
  const file = env.LIVE_READ_LOG || READ_LOG;
  try {
    fs.mkdirSync(dirname(file), { recursive: true });
    fs.appendFileSync(file, `${path}\n`);
  } catch {
    // A note the runner refresh misses only leaves the copy as it was.
  }
}

/** A page's file name, as every measure-live script names it. */
export const pageName = (path) => path.replace(/\//g, '_').replace(/^_|_$/g, '') || 'home';

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Whether `file` (a path in the copy) is a `kind` reading of `path` at `width`. */
export function isReading(file, kind, path, width) {
  const name = escape(pageName(path));
  if (kind === 'text') return file === `text/${pageName(path)}.txt`;
  if (kind === 'measure' || kind === 'colours') return file === `${kind}/${pageName(path)}_${width}.txt`;
  if (kind === 'shots') return new RegExp(`^shots/${name}_${width}_\\d+\\.png$`).test(file);
  return false;
}

/** The segment number of a saved screenshot. */
const segment = (file) => Number(file.match(/_(\d+)\.png$/)[1]);

/**
 * Where the copy is read from, or null when it doesn't apply: only for live
 * itself, never our build or a Preview. LIVE_SNAPSHOT (a local folder) is for
 * the tests, and LIVE_SNAPSHOT_OFF for the refresh, which must read live
 * itself; a Site Agent sets neither (no allow rule matches a command with a
 * variable in front).
 */
export function copySource(base, env = process.env) {
  if (env.LIVE_SNAPSHOT_OFF) return null;
  if (env.LIVE_SNAPSHOT) return { dir: env.LIVE_SNAPSHOT };
  if (base === LIVE || base === 'https://www.chesamel.com') return { url: SNAPSHOT_RAW };
  return null;
}

async function readCopy(source, rel) {
  if (source.dir) return fs.readFileSync(join(source.dir, rel));
  const r = await fetch(`${source.url}/${encodeURI(rel)}`);
  if (!r.ok) throw new Error(`${rel} answered ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

/** "2026-12-09 10:04 UTC" from an ISO time. */
export const when = (iso) => `${String(iso).slice(0, 16).replace('T', ' ')} UTC`;

/** The line put on top of a text reading taken from the copy. */
export const copyHeader = (captured) =>
  `# Saved copy of live, captured ${when(captured)}: live's bot check blocked this run, so this was read from the copy, not live (#1122).`;

/**
 * Live or the copy, for one script run. `open()` loads a page as openPage()
 * does; when live still answers with its bot check after the retries, it
 * says so and answers false, and from then on answers false at once for every
 * later page in the run (no more minutes of retries). `use()` then copies the
 * page's saved readings into the script's own output folder.
 */
export function liveCopy(base, { env = process.env, log = (m) => console.error(m), say = (m) => console.log(m) } = {}) {
  const source = copySource(base, env);
  let blocked = false;
  let manifest;
  return {
    get blocked() {
      return blocked;
    },
    /** true when live answered; false when the copy must be read. A bot check with no copy to read throws, as before. */
    async open(page, url) {
      if (blocked) return false;
      try {
        await openPage(page, url, { env, log });
        // Live itself answered: note the page for a runner's refresh of the copy (#1126).
        if (source) noteRead(url.startsWith(base) ? url.slice(base.length) || '/' : url, env);
        return true;
      } catch (e) {
        if (!(e instanceof BotCheckError) || !source) throw e;
        log(e.message);
        log("Reading the saved copy of live instead, for this page and every later one in this run (#1122). A bot check is never a reason to stop: say in the pull request that you used the copy, and its date.");
        blocked = true;
        return false;
      }
    },
    /**
     * Writes `kind`'s saved readings of `path` (at `width`) into `dir`, as the
     * script would have; `only` keeps those screenshot segments. Answers the
     * files written. Anything it can't give sets exit code 1, with a plain line.
     */
    async use(kind, path, width, dir, { only = null } = {}) {
      const at = width ? ` at ${width}px` : '';
      const out = dir instanceof URL ? fileURLToPath(dir) : dir;
      try {
        manifest ??= JSON.parse((await readCopy(source, MANIFEST)).toString('utf8'));
      } catch (e) {
        log(`The saved copy of live couldn't be read (${e.message}), so ${path}${at} wasn't measured. Say so in the pull request as "Unverified:" and carry on (#1122).`);
        process.exitCode = 1;
        return [];
      }
      const entry = manifest.pages?.[path];
      const files = (entry?.files ?? []).filter((f) => isReading(f, kind, path, width) && (!only || only.includes(segment(f))));
      if (!files.length) {
        const has = (entry?.files ?? []).filter((f) => f.startsWith(`${kind}/`));
        log(
          `The saved copy of live has no ${kind} reading of ${path}${at}` +
            (entry ? ` (it has ${has.length ? has.join(', ') : 'none of that kind'}, captured ${when(entry.captured)})` : " (that page isn't in it)") +
            ', so it wasn\'t measured. Use the nearest reading the copy has, or say so in the pull request as "Unverified:", and carry on (#1122).',
        );
        process.exitCode = 1;
        return [];
      }
      fs.mkdirSync(out, { recursive: true });
      const written = [];
      for (const f of files) {
        let body = await readCopy(source, f);
        if (f.endsWith('.txt')) body = Buffer.concat([Buffer.from(`${copyHeader(entry.captured)}\n`), body]);
        const target = join(out, f.slice(f.indexOf('/') + 1));
        fs.writeFileSync(target, body);
        written.push(target);
      }
      say(`Used the saved copy of live, captured ${when(entry.captured)}, for ${path}${at} (${kind}): ${files.map((f) => f.slice(f.indexOf('/') + 1)).join(', ')}`);
      return written;
    },
  };
}
