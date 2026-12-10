// Puts the hashes of the built pages' inline scripts into the
// Content-Security-Policy header (#1178; enforcing since #1211). public/_headers holds
// the policy with the placeholder INLINE_SCRIPT_HASHES in its script-src;
// after `astro build` this reads every built page (live's uploads under
// wp-content aside), hashes each inline script a browser runs, and writes
// dist/_headers with the placeholder swapped for those hashes. So a change to
// an inline script never needs a hand edit of public/_headers.
// Run after `astro build` (package.json's build script): node scripts/csp-hashes.ts

import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const PLACEHOLDER = 'INLINE_SCRIPT_HASHES';

// Cloudflare Pages refuses a _headers line over 2,000 characters.
export const MAX_LINE = 2000;

// The alarm (#1212): the build fails once the Content-Security-Policy line
// passes 1,900 characters, leaving room under Cloudflare's limit. When it
// trips, move inline scripts to files (each then needs no hash) rather than
// raising it.
export const CSP_ALARM = 1900;

const CSP_LINE = /^\s*Content-Security-Policy(?:-Report-Only)?\s*:/i;

// Script types a browser runs; any other type (application/ld+json) is a data
// block, which a Content Security Policy never checks.
const RUN_TYPES = new Set(['', 'module', 'text/javascript', 'application/javascript']);

function attribute(attrs: string, name: string): string | undefined {
  const match = new RegExp(`(?:^|\\s)${name}(?:\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+)))?`, 'i').exec(attrs);
  if (!match) return undefined;
  return match[1] ?? match[2] ?? match[3] ?? '';
}

// The CSP source of each inline script in `html` that a browser runs
// ('sha256-…'), in order, repeats kept.
export function inlineScriptHashes(html: string): string[] {
  const hashes: string[] = [];
  for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    const [, attrs, body] = match;
    if (attribute(attrs, 'src') !== undefined) continue;
    if (!RUN_TYPES.has((attribute(attrs, 'type') ?? '').trim().toLowerCase())) continue;
    hashes.push(`'sha256-${createHash('sha256').update(body, 'utf8').digest('base64')}'`);
  }
  return hashes;
}

// `headers` (a _headers file) with the placeholder replaced by `hashes`, each
// once, sorted so a rebuild of the same site writes the same file.
export function withScriptHashes(headers: string, hashes: Iterable<string>): string {
  if (!headers.includes(PLACEHOLDER)) throw new Error(`csp-hashes: no ${PLACEHOLDER} in _headers`);
  const sources = [...new Set(hashes)].sort().join(' ');
  const out = headers.replaceAll(PLACEHOLDER, sources);
  const csp = out.split('\n').find((line) => CSP_LINE.test(line) && line.length > CSP_ALARM);
  if (csp) {
    throw new Error(
      `csp-hashes: the Content-Security-Policy line is ${csp.length} characters, over the alarm at ${CSP_ALARM} (Cloudflare's ${MAX_LINE} is the hard limit). ` +
        `Its script-src holds one hash per distinct inline script: move inline scripts to files (a script with a src needs no hash) to bring it back under ${CSP_ALARM}.`,
    );
  }
  const long = out.split('\n').find((line) => line.length > MAX_LINE);
  if (long) throw new Error(`csp-hashes: a _headers line is ${long.length} characters, over Cloudflare's ${MAX_LINE}: ${long.slice(0, 80)}…`);
  return out;
}

function htmlFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) htmlFiles(path, out);
    else if (path.endsWith('.html')) out.push(path);
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dist = fileURLToPath(new URL('../dist/', import.meta.url));
  const pages = htmlFiles(dist).filter((path) => !relative(dist, path).startsWith(`wp-content${sep}`));
  const hashes = new Set(pages.flatMap((path) => inlineScriptHashes(readFileSync(path, 'utf8'))));
  const file = join(dist, '_headers');
  const out = withScriptHashes(readFileSync(file, 'utf8'), hashes);
  writeFileSync(file, out);
  const csp = Math.max(0, ...out.split('\n').filter((line) => CSP_LINE.test(line)).map((line) => line.length));
  console.log(`csp-hashes: ${hashes.size} inline script hashes from ${pages.length} pages into dist/_headers; the CSP line is ${csp} characters (alarm at ${CSP_ALARM})`);
}
