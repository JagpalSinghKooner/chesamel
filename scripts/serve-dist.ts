// Serves the built site the way Cloudflare Pages does, so local tests see the
// same answers as a Preview: _redirects, _headers' path rules (#1178), /x to
// /x/, and 404.html for unknown addresses. `astro preview` does none of these.
// Run: node scripts/serve-dist.ts [port]

import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface Redirect {
  from: string;
  to: string;
  status: number;
}

export type Answer = { status: number; location: string } | { status: number; file: string };

export function parseRedirects(text: string): Redirect[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))
    .map((line) => {
      const [from, to, status = '302'] = line.split(/\s+/);
      // Cloudflare also supports :placeholder rules; this server doesn't, so
      // such a rule would pass on a Preview but fail locally. A * (splat) is
      // supported (#90).
      if (from.includes(':')) throw new Error(`Only exact addresses and * are supported in _redirects: ${line}`);
      return { from: decodeURI(from), to, status: Number(status) };
    });
}

// What a line's address matched: the text its * stood for ('' for an exact
// line), or null. Cloudflare's * greedily matches any characters, / included.
function matchRedirect(from: string, path: string): string | null {
  if (!from.includes('*')) return from === path ? '' : null;
  const escaped = from.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'));
  const match = new RegExp(`^${escaped.join('(.*)')}$`).exec(path);
  return match ? (match[1] ?? '') : null;
}

export interface HeaderRule {
  pattern: string;
  headers: [string, string][];
}

// A _headers file's rules (#1178): an address line, then its indented
// `Name: value` lines. A rule for a full URL (https://…) is kept but never
// matches a path, as the local server has no host to match it against.
export function parseHeaders(text: string): HeaderRule[] {
  const rules: HeaderRule[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    if (!/^\s/.test(line)) {
      rules.push({ pattern: line.trim(), headers: [] });
      continue;
    }
    const rule = rules.at(-1);
    const colon = line.indexOf(':');
    if (!rule || colon < 0) throw new Error(`Not a header line under an address in _headers: ${line}`);
    rule.headers.push([line.slice(0, colon).trim(), line.slice(colon + 1).trim()]);
  }
  return rules;
}

// The headers Cloudflare Pages adds to a file served at `pathname`: every
// matching rule's, in file order. A * matches anything, / included; a
// :placeholder one path segment.
export function headersFor(pathname: string, rules: HeaderRule[]): [string, string][] {
  let path = pathname;
  try {
    path = decodeURI(pathname);
  } catch {
    // A malformed percent-encoding is matched as written.
  }
  return rules
    .filter(({ pattern }) => {
      if (!pattern.startsWith('/')) return false;
      const source = pattern
        .split(/(\*|:[A-Za-z]\w*)/)
        .map((part) => (part === '*' ? '.*' : part.startsWith(':') ? '[^/]+' : part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')))
        .join('');
      return new RegExp(`^${source}$`).test(path);
    })
    .flatMap(({ headers }) => headers);
}

export function route(
  pathname: string,
  site: { redirects: Redirect[]; exists: (file: string) => boolean },
  search = '',
): Answer {
  const path = decodeURI(pathname);
  // Cloudflare applies the first line that matches.
  for (const redirect of site.redirects) {
    const splat = matchRedirect(redirect.from, path);
    if (splat !== null) return { status: redirect.status, location: redirect.to.replaceAll(':splat', () => splat) };
  }
  const file = path.slice(1);
  if (path.endsWith('/') && site.exists(`${file}index.html`)) return { status: 200, file: `${file}index.html` };
  if (path.endsWith('.html') && site.exists(file)) {
    return { status: 308, location: path.replace(/\/index\.html$/, '/').replace(/\.html$/, '') };
  }
  if (!path.endsWith('/') && site.exists(file)) return { status: 200, file };
  if (!path.endsWith('/') && site.exists(`${file}.html`)) return { status: 200, file: `${file}.html` };
  if (!path.endsWith('/') && site.exists(`${file}/index.html`)) return { status: 308, location: `${pathname}/${search}` };
  return { status: 404, file: '404.html' };
}

const TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  css: 'text/css',
  js: 'text/javascript',
  json: 'application/json',
  xml: 'application/xml',
  txt: 'text/plain; charset=utf-8',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  ico: 'image/x-icon',
  woff: 'font/woff',
  woff2: 'font/woff2',
  pdf: 'application/pdf',
  mp4: 'video/mp4',
};

function serve(dir: string, port: number) {
  const redirectsFile = join(dir, '_redirects');
  const headersFile = join(dir, '_headers');
  const headerRules = existsSync(headersFile) ? parseHeaders(readFileSync(headersFile, 'utf8')) : [];
  const site = {
    redirects: existsSync(redirectsFile) ? parseRedirects(readFileSync(redirectsFile, 'utf8')) : [],
    exists: (file: string) => {
      const full = join(dir, file);
      return full.startsWith(dir + sep) && existsSync(full) && statSync(full).isFile();
    },
  };
  createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    let answer: Answer;
    try {
      answer = route(url.pathname, site, url.search);
    } catch {
      // A malformed percent-encoding can't name any file.
      answer = { status: 400, file: '404.html' };
    }
    if ('location' in answer) {
      res.writeHead(answer.status, { location: answer.location }).end();
      return;
    }
    const type = TYPES[extname(answer.file).slice(1).toLowerCase()] ?? 'application/octet-stream';
    // Cloudflare adds _headers to the files it serves, not to _redirects' answers.
    const extra = headersFor(url.pathname, headerRules);
    res.writeHead(answer.status, [['content-type', type], ...extra].flat()).end(readFileSync(join(dir, answer.file)));
  }).listen(port, () => console.log(`Serving ${dir} like Cloudflare Pages on http://localhost:${port}`));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  serve(fileURLToPath(new URL('../dist', import.meta.url)), Number(process.argv[2] ?? 4321));
}
