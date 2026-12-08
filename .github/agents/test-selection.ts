// Touched tests (#792): which tests a pull request's `Build and test` runs.
// The full suite (about 1,600 browser tests, 8 minutes over 3 shards) runs on
// `main` after every merge (ci.yml's push run); a pull request runs only what
// its changes touch:
//
// - Engine-only (the harness: .github/** but ci.yml, scripts/** outside the
//   site build, docs/**, site-agents/**, tests/site-agents-*, tests/policy-*,
//   root Markdown): no site build, no browser; only the spec files that
//   import, read or name a changed file. A changed engine code file no spec
//   relates to runs every engine spec.
// - Site: the smoke and accessibility checks on the pages its changed routes
//   and content serve, every spec whose name or imports relate to a changed
//   component, and every spec it adds or changes.
// - The full suite whenever the rule can't map a change with confidence: a
//   shared layout, style, data or lib file, a component a layout reaches, a
//   public/ or urls/ file, a config or dependency change, ci.yml itself, a
//   route that serves no listed page, a deleted page, a test helper no spec
//   uses, or more than MAX_SITE_SPECS browser specs (the shards are faster).
//   When unsure, more runs, never less.
//
// Pure rules over an injected view of the repository, so the tests drive it
// with small fixtures. ci.yml runs main's copy through test-selection-check.ts.

/** A changed path, as `git diff --name-status` gives it. A rename carries its old path. */
export interface Changed {
  path: string;
  previous?: string;
  deleted?: boolean;
}

/** The pull request's tree: every tracked path, and a reader for one. */
export interface Repo {
  files: readonly string[];
  read(path: string): string | null;
}

export interface Selection {
  /** `full`: every test, in 3 shards. `list`: only `specs` and `pages`, in shard 1. */
  mode: 'full' | 'list';
  /** True when the run needs the site built and served: a site change, a page, or a spec that visits it. */
  site: boolean;
  /** True when the run needs a browser: `site`, a spec that opens a page of its own (setContent), or one that runs a browser script (#913). */
  browser: boolean;
  /** Whole spec files, relative to tests/. */
  specs: string[];
  /** Pages from tests/pages.ts whose smoke and accessibility tests run. */
  pages: string[];
  /** One line per decision, for the run summary. */
  reasons: string[];
}

/** More browser specs than this, and the 3 shards finish sooner than one. */
export const MAX_SITE_SPECS = 25;

export const SMOKE = 'tests/smoke.spec.ts';
export const A11Y = 'tests/a11y.spec.ts';
export const PAGES_FILE = 'tests/pages.ts';
/** The titles smoke.spec.ts and a11y.spec.ts give each page; the list names tests by them. */
export const SMOKE_TITLE = (page: string) => `${page} loads without errors`;
export const A11Y_TITLE = (page: string) => `${page} has no WCAG AA violations`;
const SMOKE_TEMPLATE = '`${path} loads without errors`';
const A11Y_TEMPLATE = '`${path} has no WCAG AA violations`';

/** Changing any of these can change every page or the test run itself. */
const FULL_PREFIXES = [
  'src/layouts/',
  'src/styles/',
  'src/data/',
  'src/lib/',
  'src/design-system/',
  // No page of their own, but shown on many (the team, the offices, the
  // header's services menu), so no confident page list.
  'src/content/team/',
  'src/content/offices/',
  'src/content/pillars/',
  'src/content/services/',
  'public/',
  'urls/',
];
const FULL_FILES = new Set([
  'astro.config.mjs',
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'playwright.config.ts',
  '.node-version',
  '.npmrc',
  '.github/workflows/ci.yml',
]);

/**
 * #1063: the paths whose change never reaches the website, so a pull request
 * changing only these needs no Cloudflare Preview. Written as Cloudflare's
 * build watch paths are (its Settings > Builds > Exclude paths, with Include
 * paths `*`): `*` matches any characters, `/` included, and a path with no `*`
 * matches only itself. Everything else builds a Preview: `src/**`,
 * `public/**`, `urls/**`, the site's build setup and anything new ("when
 * unsure, build"). `scripts/` is engine for the tests but not here, since the
 * build runs `scripts/prune-originals.ts` and a glob can't tell them apart.
 * One list, shared: `ENGINE_PREFIXES` below is built from it.
 */
export const NO_PREVIEW_PATHS = [
  '.github/*',
  '.claude/*',
  'docs/*',
  'site-agents/*',
  'worker/*',
  'tests/site-agents-*',
  'tests/policy-*',
  'AGENTS.md',
  'GLOSSARY.md',
  'HOW-IT-WORKS.md',
  'README.md',
] as const;

/** Whether `path` matches one of Cloudflare's build watch paths: `*` is any characters, `/` included (#1063). */
export function watchPathMatches(pattern: string, path: string): boolean {
  const re = new RegExp(`^${pattern.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);
  return re.test(path);
}

/**
 * #1063: whether a pull request changing `paths` (every path, a rename's old
 * one too) needs a Cloudflare Preview: true unless every path is on
 * NO_PREVIEW_PATHS. No paths, or a path list that may be cut short, needs one.
 */
export function needsPreview(paths: readonly string[]): boolean {
  if (!paths.length) return true;
  return paths.some((p) => !NO_PREVIEW_PATHS.some((g) => watchPathMatches(g, p)));
}

/** Every path a changed-files list names, a rename's old one too, for needsPreview. */
export const changedPaths = (files: readonly { filename: string; previous_filename?: string }[]) =>
  files.flatMap((f) => (f.previous_filename ? [f.filename, f.previous_filename] : [f.filename]));

/** The harness: nothing here reaches the built site. NO_PREVIEW_PATHS' folders, and scripts/ outside the build. */
const ENGINE_PREFIXES = [...NO_PREVIEW_PATHS.filter((p) => p.endsWith('/*')).map((p) => p.slice(0, -1)), 'scripts/'];
/** The layout every page is built in. */
export const BASE_LAYOUT = 'src/layouts/Base.astro';

const ENGINE_SPEC = /^tests\/(site-agents-|policy-)[^/]*\.spec\.ts$/;

/** Content collections with a page per file, by address prefix (src/lib/content-addresses.ts). */
const PAGE_COLLECTIONS: Record<string, string> = {
  blog: '',
  pages: '',
  'case-studies': '/case-studies',
  industries: '/industries',
  podcasts: '/podcasts',
  webinars: '/webinars',
  reports: '/reports',
};

/** The listed pages that also show a collection's items (listings, the hub, the homepage). */
const LISTINGS: Record<string, (page: string) => boolean> = {
  blog: (p) => p === '/' || p === '/insights/' || p.startsWith('/insights/blog/') || p.startsWith('/insights/news/'),
  'case-studies': (p) => p === '/' || p === '/insights/' || p.startsWith('/insights/our-work/') || p.startsWith('/industries/'),
  industries: (p) => p === '/' || p.startsWith('/industries/') || p.startsWith('/case-studies/'),
  podcasts: (p) => p === '/' || p === '/insights/' || p.startsWith('/insights/podcasts/'),
  webinars: (p) => p === '/' || p === '/insights/' || p.startsWith('/insights/webinars/'),
  reports: (p) => p === '/' || p === '/insights/' || p.startsWith('/insights/reports/'),
  pages: () => false,
};

const CODE = /\.(ts|mts|mjs|js|cjs|tsx|astro)$/;
const isSpec = (p: string) => p.startsWith('tests/') && p.endsWith('.spec.ts');

// --- The import graph -------------------------------------------------------

const IMPORT = /(?:import|export)\s[^'"`;]*?from\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)|import\s+['"]([^'"]+)['"]/g;

function resolveImport(from: string, spec: string, files: ReadonlySet<string>): string | null {
  let base: string;
  if (spec.startsWith('@/')) base = `src/${spec.slice(2)}`;
  else if (spec.startsWith('.')) base = join(dirname(from), spec);
  else return null;
  const candidates = [base, `${base}.ts`, `${base}.mts`, `${base}.mjs`, `${base}.js`, `${base}.tsx`, `${base}.astro`, `${base}/index.ts`, `${base}/index.astro`];
  if (base.endsWith('.js')) candidates.push(base.replace(/\.js$/, '.ts'));
  return candidates.find((c) => files.has(c)) ?? null;
}

function dirname(p: string) {
  const i = p.lastIndexOf('/');
  return i < 0 ? '' : p.slice(0, i);
}

function join(dir: string, rel: string) {
  const out = dir ? dir.split('/') : [];
  for (const part of rel.split('/')) {
    if (part === '..') out.pop();
    else if (part !== '.' && part !== '') out.push(part);
  }
  return out.join('/');
}

/** The repository's code files, their text and who imports whom. */
class Graph {
  readonly files: ReadonlySet<string>;
  readonly text = new Map<string, string>();
  private readonly importers = new Map<string, Set<string>>();

  constructor(repo: Repo) {
    this.files = new Set(repo.files);
    for (const f of repo.files) {
      if (!CODE.test(f) || f.startsWith('node_modules/') || f.startsWith('dist/')) continue;
      const src = repo.read(f);
      if (src === null) continue;
      this.text.set(f, src);
      for (const m of src.matchAll(IMPORT)) {
        const to = resolveImport(f, m[1] ?? m[2] ?? m[3], this.files);
        if (!to) continue;
        if (!this.importers.has(to)) this.importers.set(to, new Set());
        this.importers.get(to)!.add(f);
      }
    }
  }

  /** Every file that imports `file`, directly or through others. */
  dependents(file: string): Set<string> {
    const seen = new Set<string>();
    const stack = [file];
    while (stack.length) {
      for (const by of this.importers.get(stack.pop()!) ?? []) {
        if (!seen.has(by)) {
          seen.add(by);
          stack.push(by);
        }
      }
    }
    return seen;
  }

  /** Code files whose text names `path` as a string, or a folder holding it. */
  mentioning(path: string): Set<string> {
    const needles: RegExp[] = [];
    const quoted = (s: string) => new RegExp(`['"\`](\\./)?${escape(s)}['"\`]`);
    needles.push(quoted(path));
    // A workflow is often read by its file name alone (yml('ci.yml')).
    if (path.startsWith('.github/workflows/')) needles.push(quoted(path.slice('.github/workflows/'.length)));
    // A folder read whole: readdirSync('.github/workflows'). A folder only
    // named (a policy fixture's 'src/pages/') isn't a read.
    for (let dir = dirname(path); dir; dir = dirname(dir)) {
      needles.push(new RegExp(`\\b(readdirSync|readdir|globSync|glob|opendirSync)\\(\\s*['"\`](\\./)?${escape(dir)}/?['"\`]`));
    }
    const out = new Set<string>();
    for (const [f, src] of this.text) {
      if (f === path) continue;
      if (needles.some((n) => n.test(src)) || templates(src).some((t) => t.test(path))) out.add(f);
    }
    return out;
  }
}

/**
 * A file's template paths as patterns: `.github/agents/run-${role}.md` matches
 * .github/agents/run-developer.md. Only a template that starts with a folder
 * (a static part holding a "/") counts, so `${dir}/x` matches nothing.
 */
function templates(src: string): RegExp[] {
  const out: RegExp[] = [];
  for (const m of src.matchAll(/`(?:\.\/)?([^`\s]*?\$\{[^`\s]*)`/g)) {
    const parts = m[1].split(/\$\{[^}]*\}/);
    if (!parts[0].includes('/')) continue;
    out.push(new RegExp(`^${parts.map(escape).join('.*')}$`));
  }
  return out;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Specs among `files`, and the specs that import any helper among them. */
function specsOf(graph: Graph, files: Iterable<string>): Set<string> {
  const out = new Set<string>();
  for (const f of files) {
    if (isSpec(f)) out.add(f);
    else if (f.startsWith('tests/') || f.startsWith('.github/') || f.startsWith('scripts/') || f.startsWith('src/')) {
      for (const d of graph.dependents(f)) if (isSpec(d)) out.add(d);
    }
  }
  return out;
}

/** The specs that import (directly or not), read or name `path`. */
function relatedSpecs(graph: Graph, path: string): Set<string> {
  const direct = new Set([...graph.dependents(path), ...graph.mentioning(path)]);
  return specsOf(graph, direct);
}

// --- Routes and pages -------------------------------------------------------

type Segment = { kind: 'static'; name: string } | { kind: 'param' } | { kind: 'rest' };

/** A route file's address pattern, or null for a file Astro doesn't route (a _partial, a non-page). */
export function routeSegments(file: string): Segment[] | null {
  const m = file.match(/^src\/pages\/(.+)\.(astro|md|ts|js)$/);
  if (!m || m[1].split('/').some((s) => s.startsWith('_'))) return null;
  const parts = m[1].split('/');
  if (parts[parts.length - 1] === 'index') parts.pop();
  return parts.map((p) => (/^\[\.\.\.[^\]]+\]$/.test(p) ? { kind: 'rest' } : /^\[[^\]]+\]$/.test(p) ? { kind: 'param' } : { kind: 'static', name: p }));
}

function matches(segments: Segment[], url: string): boolean {
  const parts = url.split('/').filter(Boolean);
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    if (s.kind === 'rest') return true;
    if (i >= parts.length) return false;
    if (s.kind === 'static' && s.name !== parts[i]) return false;
  }
  return parts.length === segments.length;
}

const rank = (s: Segment) => (s.kind === 'static' ? 0 : s.kind === 'param' ? 1 : 2);

/** Astro's order: at each segment a static name beats a [param] beats a [...rest]; then a route with no rest; then the longer. */
function compareRoutes(a: Segment[], b: Segment[]): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const d = rank(a[i]) - rank(b[i]);
    if (d) return d;
  }
  const rest = (r: Segment[]) => (r.some((s) => s.kind === 'rest') ? 1 : 0);
  return rest(a) - rest(b) || b.length - a.length;
}

/** The route file in `files` that serves `url`, by Astro's priority. */
export function routeServing(url: string, files: readonly string[]): string | null {
  const routes = files
    .map((f) => ({ f, s: routeSegments(f) }))
    .filter((r): r is { f: string; s: Segment[] } => r.s !== null && matches(r.s, url))
    .sort((a, b) => compareRoutes(a.s, b.s));
  return routes[0]?.f ?? null;
}

/** The pages tests/pages.ts lists, read from its text. */
export function listedPages(source: string | null): string[] {
  if (!source) return [];
  const body = source.match(/export const pages\s*=\s*\[([\s\S]*?)\];/)?.[1] ?? '';
  return [...body.replace(/\/\/[^\n]*/g, '').matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

/** A content file's page address, or null when its collection has no page per file. */
export function contentAddress(file: string): { collection: string; url: string } | null {
  const m = file.match(/^src\/content\/([^/]+)\/(.+)\.md$/);
  if (!m || !(m[1] in PAGE_COLLECTIONS)) return null;
  return { collection: m[1], url: `${PAGE_COLLECTIONS[m[1]]}/${m[2]}/` };
}

/** `Header.astro` is header; `ui/card/index.ts` is card. */
export function componentName(file: string): string {
  const parts = file.replace(/\.[a-z]+$/, '').split('/');
  const base = parts[parts.length - 1] === 'index' ? parts[parts.length - 2] : parts[parts.length - 1];
  return base
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1-$2')
    .toLowerCase();
}

/** Specs whose file name holds the component's name as whole words (header-logo.spec.ts for Header). */
function namedSpecs(files: readonly string[], name: string): string[] {
  const words = new RegExp(`(^|-)${escape(name)}(-|$)`);
  return files.filter((f) => isSpec(f) && words.test(f.slice(f.lastIndexOf('/') + 1).replace(/\.spec\.ts$/, '')));
}

/** Specs and test helpers that visit every page of `collection` through contentFiles(). */
function collectionSpecs(graph: Graph, collection: string): Set<string> {
  const users = new Set<string>();
  for (const [f, src] of graph.text) {
    if (!f.startsWith('tests/')) continue;
    for (const m of src.matchAll(/contentFiles\(([^)]*)\)/g)) {
      const args = m[1].trim();
      if (!args || new RegExp(`['"]${escape(collection)}['"]`).test(args)) users.add(f);
    }
  }
  return specsOf(graph, users);
}

// --- The rule ---------------------------------------------------------------

/** What kind of change a path is. */
export function kindOf(path: string): 'full' | 'spec' | 'route' | 'content' | 'component' | 'test-helper' | 'engine' | 'docs' {
  if (FULL_FILES.has(path) || FULL_PREFIXES.some((p) => path.startsWith(p))) return 'full';
  if (path.startsWith('src/pages/')) return 'route';
  if (path.startsWith('src/components/')) return 'component';
  if (/^src\/content\/[^/]+\/.+\.md$/.test(path)) return contentAddress(path) ? 'content' : 'full';
  if (path.startsWith('src/')) return 'full';
  if (isSpec(path)) return 'spec';
  if (path.startsWith('tests/')) return 'test-helper';
  if (ENGINE_PREFIXES.some((p) => path.startsWith(p))) return 'engine';
  if (!path.includes('/') && path.endsWith('.md')) return 'docs';
  return 'full';
}

/** Files the site build or the test server runs, besides src/: a change to one can change every page. */
function siteBuildFiles(graph: Graph, repo: Repo): Set<string> {
  const roots = ['astro.config.mjs', 'playwright.config.ts', ...[...graph.text.keys()].filter((f) => f.startsWith('src/'))];
  const pkg = repo.read('package.json') ?? '';
  for (const m of pkg.matchAll(/node (scripts\/[^\s"]+)/g)) roots.push(m[1]);
  const out = new Set<string>(roots);
  // Everything the roots import, followed forward.
  const forward = new Map<string, string[]>();
  for (const [f, src] of graph.text) {
    forward.set(
      f,
      [...src.matchAll(IMPORT)].map((m) => resolveImport(f, m[1] ?? m[2] ?? m[3], graph.files)).filter((x): x is string => x !== null),
    );
  }
  const stack = [...roots];
  while (stack.length) {
    for (const to of forward.get(stack.pop()!) ?? []) {
      if (!out.has(to)) {
        out.add(to);
        stack.push(to);
      }
    }
  }
  return out;
}

const full = (reasons: string[]): Selection => ({ mode: 'full', site: true, browser: true, specs: [], pages: [], reasons });

/**
 * The tests a pull request runs, from its changed paths and its tree.
 * Every path of a rename counts, the old one and the new.
 */
export function selectTests(changed: readonly Changed[], repo: Repo): Selection {
  if (!changed.length) return full(['No changed files were read, so everything runs']);
  const graph = new Graph(repo);
  const pages = listedPages(repo.read(PAGES_FILE));
  const specs = new Set<string>();
  const picked = new Set<string>();
  const reasons: string[] = [];
  let siteChange = false;
  let buildFiles: Set<string> | null = null;
  const engineSpecs = () => repo.files.filter((f) => ENGINE_SPEC.test(f));

  const paths = changed.flatMap((c) => [{ path: c.path, deleted: !!c.deleted, renamed: false }, ...(c.previous ? [{ path: c.previous, deleted: true, renamed: true }] : [])]);

  for (const { path, deleted, renamed } of paths) {
    const kind = kindOf(path);
    if (kind === 'full') return full([`${path} can change every page or the test run, so everything runs`]);

    if (kind === 'spec') {
      if (!deleted) {
        specs.add(path);
        reasons.push(`${path}: changed or added, so it runs`);
      }
      continue;
    }

    if (kind === 'docs' || (kind === 'engine' && path.endsWith('.md'))) {
      const related = relatedSpecs(graph, path);
      related.forEach((s) => specs.add(s));
      reasons.push(`${path}: docs${related.size ? `, read by ${[...related].join(', ')}` : ', no test reads it'}`);
      continue;
    }

    if (kind === 'engine' || kind === 'test-helper') {
      if (kind === 'engine' && path.startsWith('scripts/')) {
        buildFiles ??= siteBuildFiles(graph, repo);
        if (buildFiles.has(path)) return full([`${path} is part of the site build or the test server, so everything runs`]);
      }
      const related = relatedSpecs(graph, path);
      if (related.size) {
        related.forEach((s) => specs.add(s));
        reasons.push(`${path}: ${[...related].join(', ')}`);
      } else if (kind === 'test-helper') {
        if (deleted) continue;
        return full([`${path} is a test helper no spec is seen to use, so everything runs`]);
      } else if (!deleted) {
        engineSpecs().forEach((s) => specs.add(s));
        reasons.push(`${path}: no spec relates to it, so every engine spec runs`);
      }
      continue;
    }

    // Site changes from here on: the site is built and checked.
    siteChange = true;

    if (kind === 'route') {
      if (deleted || renamed) return full([`${path} was deleted or moved, so everything runs`]);
      const served = pages.filter((p) => routeServing(p, repo.files) === path);
      if (!served.length) return full([`${path} serves no page tests/pages.ts lists, so everything runs`]);
      served.forEach((p) => picked.add(p));
      const related = relatedSpecs(graph, path);
      related.forEach((s) => specs.add(s));
      reasons.push(`${path}: pages ${served.join(' ')}${related.size ? `; ${[...related].join(', ')}` : ''}`);
      continue;
    }

    if (kind === 'content') {
      if (deleted || renamed) return full([`${path} was deleted or moved, so everything runs`]);
      const { collection, url } = contentAddress(path)!;
      const shown = pages.filter((p) => p === url || LISTINGS[collection](p));
      shown.forEach((p) => picked.add(p));
      const related = collectionSpecs(graph, collection);
      for (const [f, src] of graph.text) if (f.startsWith('tests/') && (src.includes(`'${url}'`) || src.includes(`"${url}"`))) specsOf(graph, [f]).forEach((s) => related.add(s));
      related.delete(SMOKE);
      related.delete(A11Y);
      related.forEach((s) => specs.add(s));
      if (!shown.length && !related.size) return full([`${path} (${url}) is on no listed page and no spec visits it, so everything runs`]);
      reasons.push(`${path} (${url}): pages ${shown.join(' ') || 'none listed'}${related.size ? `; ${[...related].join(', ')}` : ''}`);
      continue;
    }

    // A component.
    if (deleted || renamed) return full([`${path} was deleted or moved, so everything runs`]);
    const users = graph.dependents(path);
    // Base.astro wraps every page; another layout only the routes that use it.
    if (users.has(BASE_LAYOUT)) return full([`${path} is used by ${BASE_LAYOUT}, so by every page: everything runs`]);
    const routes = [...users].filter((u) => routeSegments(u) !== null);
    const served = pages.filter((p) => routes.includes(routeServing(p, repo.files) ?? ''));
    if (!served.length) return full([`${path} reaches no listed page that the rule can see, so everything runs`]);
    served.forEach((p) => picked.add(p));
    const related = new Set([...relatedSpecs(graph, path), ...namedSpecs(repo.files, componentName(path))]);
    related.forEach((s) => specs.add(s));
    reasons.push(`${path}: pages ${served.join(' ')}${related.size ? `; ${[...related].join(', ')}` : ''}`);
  }

  // Page tests need smoke.spec.ts and a11y.spec.ts to name each test by its page, as SMOKE_TITLE and A11Y_TITLE do.
  const smoke = repo.read(SMOKE) ?? '';
  const a11y = repo.read(A11Y) ?? '';
  if (picked.size && (!smoke.includes(SMOKE_TEMPLATE) || !a11y.includes(A11Y_TEMPLATE))) {
    return full(["smoke.spec.ts or a11y.spec.ts no longer names its tests by page, so everything runs"]);
  }

  const existing = [...specs].filter((s) => repo.files.includes(s)).sort();
  const source = (s: string) => graph.text.get(s) ?? repo.read(s) ?? '';
  const needsBrowser = existing.filter((s) => usesBrowser(source(s)) || runsBrowserScript(source(s), repo));
  const site = siteChange || picked.size > 0 || needsBrowser.some((s) => visitsSite(source(s)));
  const browser = site || needsBrowser.length > 0;
  const browserSpecs = needsBrowser.filter((s) => s !== SMOKE && s !== A11Y).length;
  if (browserSpecs > MAX_SITE_SPECS) return full([`${browserSpecs} browser specs touched, more than ${MAX_SITE_SPECS}, so the 3 shards run everything`]);
  // A whole smoke or a11y file already covers each picked page.
  const wholePages = existing.includes(SMOKE) && existing.includes(A11Y);
  return {
    mode: 'list',
    site,
    browser,
    specs: existing.map((s) => s.slice('tests/'.length)),
    pages: wholePages ? [] : [...picked].sort(),
    reasons,
  };
}

/** True when a spec asks Playwright for a page, browser, context, request or baseURL, or launches a browser itself. */
export function usesBrowser(source: string): boolean {
  return /async\s*\(\s*\{[^}]*\b(page|browser|context|request|baseURL)\b[^}]*\}\s*(,[^)]*)?\)\s*=>/.test(source) || /\bchromium\.launch\b|from ['"]playwright['"]/.test(source);
}

/** The measure-live scripts each launch Chromium (#913). */
export const MEASURE_LIVE = 'scripts/measure-live/';
const RUNS_PROCESS = /\b(spawn|spawnSync|exec|execSync|execFile|execFileSync|fork)\s*\(/;

/** True when a script's own code launches a browser: it imports chromium or playwright. */
export function launchesBrowser(source: string): boolean {
  return (
    /\bchromium\.launch\b/.test(source) ||
    /\bfrom\s*['"](playwright|playwright-core)['"]|\brequire\(\s*['"](playwright|playwright-core)['"]\s*\)/.test(source) ||
    /import\s*\{[^}]*\bchromium\b[^}]*\}\s*from\s*['"]@playwright\/test['"]/.test(source)
  );
}

/**
 * True when a spec runs, in a process of its own (spawn, exec, fork), a script
 * that launches a browser: any scripts/measure-live/ script, or a script whose
 * code imports chromium or playwright (#913). usesBrowser() can't see that
 * browser, since it starts in the child, so without this a selection holding
 * only such a spec installs none (#887's hiccup).
 */
export function runsBrowserScript(source: string, repo: Repo): boolean {
  if (!RUNS_PROCESS.test(source)) return false;
  if (new RegExp(`['"\`](\\./)?${escape(MEASURE_LIVE)}`).test(source)) return true;
  const named = templates(source);
  for (const f of repo.files) {
    if (!f.startsWith('scripts/') || !CODE.test(f)) continue;
    const quoted = new RegExp(`['"\`](\\./)?${escape(f)}['"\`]`);
    if (!quoted.test(source) && !named.some((t) => t.test(f))) continue;
    if (launchesBrowser(repo.read(f) ?? '')) return true;
  }
  return false;
}

/** True when a browser spec loads an address (the built site, through baseURL), not only content it sets itself. */
export function visitsSite(source: string): boolean {
  return usesBrowser(source) && /\.goto\(|\brequest\.(get|post|put|head|fetch)\(|\bbaseURL\b/.test(source);
}

/**
 * The Playwright --test-list for a `list` selection: one line per whole spec,
 * and each picked page's smoke and accessibility test by title (smoke.spec.ts
 * or a11y.spec.ts already whole needs no page lines).
 */
export function testList(selection: Selection): string {
  if (selection.mode !== 'list') throw new Error('Only a list selection has a test list');
  const lines = [...selection.specs];
  for (const [file, title] of [
    ['smoke.spec.ts', SMOKE_TITLE],
    ['a11y.spec.ts', A11Y_TITLE],
  ] as const) {
    if (selection.specs.includes(file)) continue;
    for (const page of selection.pages) lines.push(`${file} › ${title(page)}`);
  }
  return lines.length ? `${lines.join('\n')}\n` : '';
}

/** Parses `git diff --name-status -M` output. */
export function parseNameStatus(text: string): Changed[] {
  const out: Changed[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    const [status, a, b] = line.split('\t');
    if (status.startsWith('R') || status.startsWith('C')) out.push({ path: b, ...(status.startsWith('R') ? { previous: a } : {}) });
    else if (status === 'D') out.push({ path: a, deleted: true });
    else out.push({ path: a });
  }
  return out;
}
