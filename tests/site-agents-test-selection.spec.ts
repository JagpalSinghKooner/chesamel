import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import {
  A11Y_TITLE,
  MAX_SITE_SPECS,
  SMOKE_TITLE,
  componentName,
  contentAddress,
  kindOf,
  launchesBrowser,
  listedPages,
  parseNameStatus,
  routeServing,
  runsBrowserScript,
  selectTests,
  testList,
  usesBrowser,
  visitsSite,
  type Changed,
  type Repo,
} from '../.github/agents/test-selection.ts';
import { pages as realPages } from './pages';

// Touched tests (#792): a pull request runs only the tests its changes touch;
// the full suite runs on main after each merge. The selector's rules, on a
// small made-up repository.

const SMOKE = "for (const path of pages) {\n  test(`${path} loads without errors`, async ({ page }) => {\n    await page.goto(path);\n  });\n}\n";
const A11Y = "import { revealAll } from './reveal-all';\nfor (const path of pages) {\n  test(`${path} has no WCAG AA violations`, async ({ page }) => {\n    await page.goto(path);\n  });\n}\n";
const visits = (extra = '') => `${extra}\ntest('x', async ({ page }) => {\n  await page.goto('/');\n});\n`;
const unit = (extra = '') => `${extra}\ntest('x', () => {\n  expect(1).toBe(1);\n});\n`;

const FIXTURE: Record<string, string> = {
  'package.json': '{ "scripts": { "serve": "node scripts/serve-dist.ts", "build": "astro build" } }',
  'astro.config.mjs': "import { x } from './scripts/build-helper.ts';\n",
  'playwright.config.ts': "import { portProblem } from './scripts/port-check';\n",
  'AGENTS.md': '# Agents',
  'docs/agents/notes.md': '# Notes',
  'docs/adr/0001.md': '# ADR',
  '.github/workflows/ci.yml': 'name: CI',
  '.github/workflows/review.yml': 'name: Agent review',
  '.github/agents/foo.ts': 'export const foo = 1;\n',
  '.github/agents/bar.ts': "import { foo } from './foo.ts';\nexport const bar = foo;\n",
  '.github/agents/orphan.ts': 'export const orphan = 1;\n',
  '.github/agents/run-developer.md': '# Run',
  'scripts/serve-dist.ts': 'export {};\n',
  'scripts/port-check.ts': 'export const portProblem = () => null;\n',
  'scripts/build-helper.ts': 'export const x = 1;\n',
  'scripts/measure/text.mjs': 'export const text = 1;\n',
  'site-agents/developer/role.md': '# Role',
  'src/layouts/Base.astro': "---\nimport Header from '../components/organisms/Header.astro';\n---\n",
  'src/layouts/SectionsPage.astro': "---\nimport Base from './Base.astro';\nimport { Card } from '@/components/ui/card';\n---\n",
  'src/components/organisms/Header.astro': '<header />',
  'src/components/ui/card/index.ts': 'export const Card = 1;\n',
  'src/components/molecules/IndustryCard.astro': '<div />',
  'src/components/molecules/Orphan.astro': '<div />',
  'src/styles/global.css': '',
  'src/data/site.ts': '',
  'src/pages/index.astro': "---\nimport SectionsPage from '../layouts/SectionsPage.astro';\n---\n",
  'src/pages/[...slug].astro': "---\nimport SectionsPage from '../layouts/SectionsPage.astro';\n---\n",
  'src/pages/industries/index.astro': "---\nimport Base from '../../layouts/Base.astro';\nimport IndustryCard from '../../components/molecules/IndustryCard.astro';\n---\n",
  'src/pages/industries/[slug].astro': "---\nimport Base from '../../layouts/Base.astro';\n---\n",
  'src/pages/insights/blog/[...page].astro': "---\nimport Base from '../../../layouts/Base.astro';\n---\n",
  'src/pages/robots.txt.ts': 'export const GET = () => new Response("");\n',
  'src/content/blog/post.md': '---\ntitle: A post\n---\n',
  'src/content/blog/news/item.md': '---\ntitle: News\n---\n',
  'src/content/pages/about.md': '---\ntitle: About\n---\n',
  'src/content/case-studies/x.md': '---\ntitle: X\n---\n',
  'src/content/team/someone.md': '---\nname: Someone\n---\n',
  'public/_redirects': '',
  'urls/live.txt': '',
  'tests/pages.ts': "export const pages = [\n  '/',\n  // A comment with '/quoted/' text\n  '/about/',\n  '/post/',\n  '/insights/',\n  '/insights/blog/',\n  '/industries/',\n  '/industries/finance/',\n  '/case-studies/x/',\n];\n",
  'tests/smoke.spec.ts': SMOKE,
  'tests/a11y.spec.ts': A11Y,
  'tests/reveal-all.ts': 'export const revealAll = 1;\n',
  'tests/unused-helper.ts': 'export const unused = 1;\n',
  'tests/header-logo.spec.ts': visits(),
  'tests/industry-card.spec.ts': visits(),
  'tests/about-page.spec.ts': visits(),
  'tests/every-blog-post.spec.ts': visits("const addresses = [...contentFiles('blog').keys()];"),
  'tests/headings.spec.ts': visits('const all = [...contentFiles().keys()];'),
  'tests/every-case-study.spec.ts': visits("const a = [...contentFiles('case-studies', 'industries').keys()];"),
  'tests/site-agents-bar.spec.ts': unit("import { bar } from '../.github/agents/bar';"),
  'tests/site-agents-workflows.spec.ts': unit("const files = readdirSync('.github/workflows');"),
  'tests/site-agents-agents-md.spec.ts': unit("const text = readFileSync('AGENTS.md', 'utf8');"),
  'tests/site-agents-run-rules.spec.ts': unit("const t = (role) => readFileSync(`.github/agents/run-${role}.md`, 'utf8');"),
  'tests/policy-paths.spec.ts': unit("const risky = ['src/pages/', 'src/components/molecules/IndustryCard.astro'];"),
  'tests/site-agents-measure.spec.ts': "import { text } from '../scripts/measure/text.mjs';\ntest('x', async ({ page }) => {\n  await page.setContent('<p>x</p>');\n});\n",
};

const repo = (files: Record<string, string> = FIXTURE): Repo => ({ files: Object.keys(files), read: (p) => files[p] ?? null });
const select = (changed: (string | Changed)[], files?: Record<string, string>) =>
  selectTests(
    changed.map((c) => (typeof c === 'string' ? { path: c } : c)),
    repo(files),
  );

test.describe('engine-only pull requests: no site build, no browser', () => {
  test('a changed engine file runs the specs that import it, directly or through another file', () => {
    const s = select(['.github/agents/foo.ts']);
    expect(s).toMatchObject({ mode: 'list', site: false, browser: false, pages: [] });
    expect(s.specs).toEqual(['site-agents-bar.spec.ts']);
  });

  test('a changed workflow runs the specs that read the workflows folder', () => {
    expect(select(['.github/workflows/review.yml']).specs).toEqual(['site-agents-workflows.spec.ts']);
  });

  test('a file read by a template path counts (`.github/agents/run-${role}.md`)', () => {
    const s = select(['.github/agents/run-developer.md']);
    expect(s.specs).toEqual(['site-agents-run-rules.spec.ts']);
    expect(s.site).toBe(false);
  });

  test('root Markdown runs the specs that read it; docs no spec reads run nothing', () => {
    expect(select(['AGENTS.md']).specs).toEqual(['site-agents-agents-md.spec.ts']);
    const none = select(['docs/agents/notes.md', 'docs/adr/0001.md', 'site-agents/developer/role.md']);
    expect(none).toMatchObject({ mode: 'list', site: false, browser: false, specs: [], pages: [] });
    expect(testList(none)).toBe('');
  });

  test('an engine code file no spec relates to runs every engine spec, never nothing', () => {
    const s = select(['.github/agents/orphan.ts']);
    expect(s.mode).toBe('list');
    expect(s.specs).toEqual(['policy-paths.spec.ts', 'site-agents-agents-md.spec.ts', 'site-agents-bar.spec.ts', 'site-agents-measure.spec.ts', 'site-agents-run-rules.spec.ts', 'site-agents-workflows.spec.ts']);
    // site-agents-measure opens a page of its own: a browser, still no site build.
    expect(s).toMatchObject({ site: false, browser: true });
  });

  test("a script a spec uses in a page of its own needs a browser but no site build", () => {
    expect(select(['scripts/measure/text.mjs'])).toMatchObject({ mode: 'list', site: false, browser: true, specs: ['site-agents-measure.spec.ts'] });
  });

  test('a changed or added engine spec runs itself', () => {
    expect(select(['tests/site-agents-bar.spec.ts']).specs).toEqual(['site-agents-bar.spec.ts']);
    expect(select(['tests/site-agents-new.spec.ts'], { ...FIXTURE, 'tests/site-agents-new.spec.ts': unit() }).specs).toEqual(['site-agents-new.spec.ts']);
  });

  test('a deleted spec runs nothing, and a missing one is never listed', () => {
    expect(select([{ path: 'tests/site-agents-bar.spec.ts', deleted: true }]).specs).toEqual([]);
    expect(select(['tests/site-agents-gone.spec.ts']).specs).toEqual([]);
  });

  test("a path fixture naming a folder (policy's 'src/pages/') isn't a read of it", () => {
    expect(select(['src/pages/industries/[slug].astro']).specs).not.toContain('policy-paths.spec.ts');
  });
});

test.describe('site pull requests: their pages, their components, their specs', () => {
  test('a route runs smoke and accessibility on the listed pages it serves', () => {
    expect(select(['src/pages/industries/[slug].astro'])).toMatchObject({ mode: 'list', site: true, browser: true, pages: ['/industries/finance/'], specs: [] });
    expect(select(['src/pages/industries/index.astro']).pages).toEqual(['/industries/']);
    // The catch-all serves only what no other route does.
    expect(select(['src/pages/[...slug].astro']).pages).toEqual(['/about/', '/case-studies/x/', '/insights/', '/post/']);
    expect(select(['src/pages/index.astro']).pages).toEqual(['/']);
  });

  test('a component runs its pages, the specs named after it and the specs that name its file', () => {
    const s = select(['src/components/molecules/IndustryCard.astro']);
    expect(s).toMatchObject({ mode: 'list', site: true, pages: ['/industries/'] });
    expect(s.specs).toEqual(['industry-card.spec.ts', 'policy-paths.spec.ts']);
  });

  test('a content file runs its own page, the listings that show it and the specs that visit its collection', () => {
    const s = select(['src/content/blog/post.md']);
    expect(s.pages).toEqual(['/', '/insights/', '/insights/blog/', '/post/']);
    expect(s.specs).toEqual(['every-blog-post.spec.ts', 'headings.spec.ts']);
    expect(s.site).toBe(true);
  });

  test('a page with its own spec: the spec that visits its address runs too', () => {
    const files = { ...FIXTURE, 'tests/about-page.spec.ts': "test('x', async ({ page }) => {\n  await page.goto('/about/');\n});\n" };
    const s = select(['src/content/pages/about.md'], files);
    expect(s.pages).toEqual(['/about/']);
    expect(s.specs).toContain('about-page.spec.ts');
  });

  test('a changed spec of the site runs itself, with the build', () => {
    expect(select(['tests/header-logo.spec.ts'])).toMatchObject({ mode: 'list', site: true, browser: true, specs: ['header-logo.spec.ts'], pages: [] });
  });

  test('a test helper runs every spec that imports it, whole', () => {
    const s = select(['tests/reveal-all.ts']);
    expect(s.specs).toEqual(['a11y.spec.ts']);
    expect(s.site).toBe(true);
  });

  test('an engine change beside a site change runs both', () => {
    const s = select(['.github/agents/foo.ts', 'src/pages/industries/index.astro']);
    expect(s).toMatchObject({ mode: 'list', site: true, pages: ['/industries/'] });
    expect(s.specs).toEqual(['site-agents-bar.spec.ts']);
  });
});

test.describe('the full suite whenever a change has no confident map', () => {
  const full = (...paths: (string | Changed)[]) => {
    const s = select(paths);
    expect(s.mode, JSON.stringify(paths)).toBe('full');
    expect(s.reasons.length).toBeGreaterThan(0);
    return s;
  };

  test('shared layouts, styles, data and lib, config, dependencies, public/ and urls/', () => {
    for (const p of ['src/layouts/SectionsPage.astro', 'src/styles/global.css', 'src/data/site.ts', 'src/lib/seo.ts', 'src/design-system/colours.ts', 'astro.config.mjs', 'package.json', 'package-lock.json', 'playwright.config.ts', 'tsconfig.json', '.node-version', 'public/_redirects', 'urls/live.txt', 'src/content.config.ts', 'src/content/blog-schema.ts']) {
      full(p);
    }
  });

  test('ci.yml itself', () => {
    full('.github/workflows/ci.yml');
  });

  test('a component a layout reaches is on every page', () => {
    expect(full('src/components/organisms/Header.astro').reasons[0]).toContain('src/layouts/Base.astro');
  });

  test('a component no listed page reaches', () => {
    full('src/components/molecules/Orphan.astro');
  });

  test('a route that serves no listed page (an endpoint)', () => {
    full('src/pages/robots.txt.ts');
  });

  test('a deleted or moved page, route or content', () => {
    full({ path: 'src/pages/industries/[slug].astro', deleted: true });
    full({ path: 'src/content/blog/post.md', deleted: true });
    full({ path: 'src/content/blog/renamed.md', previous: 'src/content/blog/post.md' });
    // A move out of src/ still counts its old path.
    full({ path: 'docs/old-page.md', previous: 'src/content/pages/about.md' });
  });

  test('content with no page of its own (team, offices, pillars, services)', () => {
    full('src/content/team/someone.md');
  });

  test('a script the site build or the test server runs', () => {
    full('scripts/serve-dist.ts');
    full('scripts/port-check.ts');
    full('scripts/build-helper.ts');
  });

  test('a test helper no spec is seen to use', () => {
    full('tests/unused-helper.ts');
  });

  test('an unknown path', () => {
    full('.gitignore');
    full('Dockerfile');
  });

  test('no changed files read', () => {
    expect(selectTests([], repo()).mode).toBe('full');
  });

  test(`more than ${MAX_SITE_SPECS} browser specs`, () => {
    const files = { ...FIXTURE };
    const many = Array.from({ length: MAX_SITE_SPECS + 1 }, (_, i) => `tests/many-${i}.spec.ts`);
    for (const f of many) files[f] = visits();
    expect(select(many, files).mode).toBe('full');
    expect(select(many.slice(1), files).mode).toBe('list');
  });

  test("smoke.spec.ts or a11y.spec.ts no longer naming tests by page, so page lines would match nothing", () => {
    const files = { ...FIXTURE, 'tests/smoke.spec.ts': SMOKE.replace('loads without errors', 'loads') };
    expect(select(['src/pages/industries/index.astro'], files).mode).toBe('full');
  });
});

test.describe('the test list', () => {
  test('whole specs by file, and each page by its smoke and accessibility titles', () => {
    expect(testList({ mode: 'list', site: true, browser: true, specs: ['industry-card.spec.ts'], pages: ['/industries/'], reasons: [] })).toBe(
      'industry-card.spec.ts\nsmoke.spec.ts › /industries/ loads without errors\na11y.spec.ts › /industries/ has no WCAG AA violations\n',
    );
  });

  test('a whole smoke or a11y file needs no page lines', () => {
    expect(testList({ mode: 'list', site: true, browser: true, specs: ['a11y.spec.ts'], pages: ['/'], reasons: [] })).toBe('a11y.spec.ts\nsmoke.spec.ts › / loads without errors\n');
    // Both whole: the selector drops the pages.
    const s = select(['tests/smoke.spec.ts', 'tests/a11y.spec.ts', 'src/pages/industries/index.astro']);
    expect(s.pages).toEqual([]);
    expect(testList(s)).toBe('a11y.spec.ts\nsmoke.spec.ts\n');
  });

  test('a full selection has no list', () => {
    expect(() => testList({ mode: 'full', site: true, browser: true, specs: [], pages: [], reasons: [] })).toThrow();
  });

  test("the real smoke.spec.ts and a11y.spec.ts still name each test as SMOKE_TITLE and A11Y_TITLE say", () => {
    expect(readFileSync('tests/smoke.spec.ts', 'utf8')).toContain('`${path} loads without errors`');
    expect(readFileSync('tests/a11y.spec.ts', 'utf8')).toContain('`${path} has no WCAG AA violations`');
    expect(SMOKE_TITLE('/x/')).toBe('/x/ loads without errors');
    expect(A11Y_TITLE('/x/')).toBe('/x/ has no WCAG AA violations');
  });

  test('a page line resolves to exactly its smoke and accessibility tests (Playwright --list)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'test-list-'));
    try {
      const list = join(dir, 'list.txt');
      writeFileSync(list, testList({ mode: 'list', site: true, browser: true, specs: [], pages: ['/', '/contact/'], reasons: [] }));
      const out = execFileSync('npx', ['playwright', 'test', '--list', `--test-list=${list}`], { encoding: 'utf8', env: { ...process.env, NO_WEB_SERVER: '1' } });
      const lines = out.split('\n').filter((l) => l.includes('›'));
      expect(lines.map((l) => l.replace(/^.*?› /, '').replace(/:\d+:\d+/, ''))).toEqual([
        'a11y.spec.ts › / has no WCAG AA violations',
        'a11y.spec.ts › /contact/ has no WCAG AA violations',
        'smoke.spec.ts › / loads without errors',
        'smoke.spec.ts › /contact/ loads without errors',
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

test.describe('the pieces', () => {
  test('kinds of path', () => {
    expect(kindOf('.github/agents/x.ts')).toBe('engine');
    expect(kindOf('.github/actions/api-budget/budget.mjs')).toBe('engine');
    expect(kindOf('.github/policy/policy.ts')).toBe('engine');
    expect(kindOf('.github/workflows/review.yml')).toBe('engine');
    expect(kindOf('.github/workflows/ci.yml')).toBe('full');
    expect(kindOf('scripts/measure-live/shots.mjs')).toBe('engine');
    expect(kindOf('docs/agents/handoff.md')).toBe('engine');
    expect(kindOf('site-agents/scopes.json')).toBe('engine');
    expect(kindOf('GLOSSARY.md')).toBe('docs');
    expect(kindOf('tests/site-agents-x.spec.ts')).toBe('spec');
    expect(kindOf('tests/url-parity/site.spec.ts')).toBe('spec');
    expect(kindOf('tests/pages.ts')).toBe('test-helper');
    expect(kindOf('src/pages/index.astro')).toBe('route');
    expect(kindOf('src/components/atoms/Button.astro')).toBe('component');
    expect(kindOf('src/content/blog/x.md')).toBe('content');
    expect(kindOf('src/content/team/x.md')).toBe('full');
    expect(kindOf('src/noindex.mjs')).toBe('full');
  });

  test("Astro's route priority: static, then [param], then [...rest]", () => {
    const files = Object.keys(FIXTURE);
    expect(routeServing('/', files)).toBe('src/pages/index.astro');
    expect(routeServing('/industries/', files)).toBe('src/pages/industries/index.astro');
    expect(routeServing('/industries/finance/', files)).toBe('src/pages/industries/[slug].astro');
    expect(routeServing('/industries/finance/more/', files)).toBe('src/pages/[...slug].astro');
    expect(routeServing('/insights/blog/', files)).toBe('src/pages/insights/blog/[...page].astro');
    expect(routeServing('/insights/blog/page/2/', files)).toBe('src/pages/insights/blog/[...page].astro');
    expect(routeServing('/about/', files)).toBe('src/pages/[...slug].astro');
    expect(routeServing('/x/', ['src/pages/_partial.astro'])).toBeNull();
  });

  test("the real site's listed pages each have a route", () => {
    const files = execFileSync('git', ['ls-files', 'src/pages'], { encoding: 'utf8' }).split('\n').filter(Boolean);
    for (const p of realPages) expect(routeServing(p, files), p).not.toBeNull();
    expect(routeServing('/industries/finance/', files)).toBe('src/pages/industries/[slug].astro');
    expect(routeServing('/services/marketing-engine/', files)).toBe('src/pages/services/[pillar]/index.astro');
  });

  test('content addresses follow src/lib/content-addresses.ts', () => {
    expect(contentAddress('src/content/blog/post.md')).toEqual({ collection: 'blog', url: '/post/' });
    expect(contentAddress('src/content/blog/news/item.md')).toEqual({ collection: 'blog', url: '/news/item/' });
    expect(contentAddress('src/content/pages/who-we-are/our-team.md')).toEqual({ collection: 'pages', url: '/who-we-are/our-team/' });
    expect(contentAddress('src/content/case-studies/x.md')).toEqual({ collection: 'case-studies', url: '/case-studies/x/' });
    expect(contentAddress('src/content/team/x.md')).toBeNull();
    expect(contentAddress('src/content/services/p/s.md')).toBeNull();
  });

  test('component names', () => {
    expect(componentName('src/components/organisms/Header.astro')).toBe('header');
    expect(componentName('src/components/molecules/LatestInsightsSlider.astro')).toBe('latest-insights-slider');
    expect(componentName('src/components/ui/card/index.ts')).toBe('card');
    expect(componentName('src/components/molecules/CTABand.astro')).toBe('cta-band');
  });

  test('listedPages reads the real tests/pages.ts, comments left out', () => {
    expect(listedPages(readFileSync('tests/pages.ts', 'utf8'))).toEqual(realPages);
    expect(listedPages(FIXTURE['tests/pages.ts'])).not.toContain('/quoted/');
  });

  test('browser and site use', () => {
    expect(usesBrowser(visits())).toBe(true);
    expect(visitsSite(visits())).toBe(true);
    expect(usesBrowser(unit())).toBe(false);
    expect(usesBrowser(FIXTURE['tests/site-agents-measure.spec.ts'])).toBe(true);
    expect(visitsSite(FIXTURE['tests/site-agents-measure.spec.ts'])).toBe(false);
    // An object literal with a `page` key isn't a fixture.
    expect(usesBrowser("test('x', () => { f({ page: 2 }); });")).toBe(false);
    expect(usesBrowser("test.beforeAll(async ({ browser }) => {});")).toBe(true);
    expect(visitsSite("test('x', async ({ request }) => { await request.get('/robots.txt'); });")).toBe(true);
  });

  test('a spec that runs a measure-live script in a child process is a browser spec (#913)', () => {
    const files = {
      ...FIXTURE,
      'scripts/measure-live/motion.mjs': "import { chromium } from '@playwright/test';\n",
      'scripts/measure-live/args.mjs': 'export const parse = () => ({});\n',
      'tests/measure-live-open.spec.ts': unit("import { spawn } from 'node:child_process';\nconst child = spawn('node', ['scripts/measure-live/motion.mjs', '/menu.html']);"),
      'tests/measure-live-docs.spec.ts': unit("const source = readFileSync(`scripts/measure-live/${script}`, 'utf8');"),
    };
    const s = select(['scripts/measure-live/motion.mjs'], files);
    expect(s).toMatchObject({ mode: 'list', site: false, browser: true });
    expect(s.specs).toContain('measure-live-open.spec.ts');
    // Only reading a script's text starts no browser.
    expect(select(['tests/measure-live-docs.spec.ts'], files)).toMatchObject({ mode: 'list', site: false, browser: false });
    // A template path to the folder counts, as tests/measure-live.spec.ts runs `scripts/measure-live/${script}`.
    const template = "import { spawnSync } from 'node:child_process';\nconst r = spawnSync('node', [`scripts/measure-live/${script}`]);";
    expect(runsBrowserScript(template, repo(files))).toBe(true);
  });

  test('a spec that runs any script importing chromium or playwright is a browser spec (#913)', () => {
    const files = {
      ...FIXTURE,
      'scripts/shoot.mjs': "import { chromium } from 'playwright';\nawait chromium.launch();\n",
      'scripts/plain.mjs': "import { readFileSync } from 'node:fs';\n",
      'tests/shoot.spec.ts': unit("import { execFileSync } from 'node:child_process';\nexecFileSync('node', ['scripts/shoot.mjs']);"),
      'tests/plain.spec.ts': unit("import { execFileSync } from 'node:child_process';\nexecFileSync('node', ['scripts/plain.mjs']);"),
    };
    expect(select(['scripts/shoot.mjs'], files)).toMatchObject({ mode: 'list', site: false, browser: true, specs: ['shoot.spec.ts'] });
    expect(select(['scripts/plain.mjs'], files)).toMatchObject({ mode: 'list', site: false, browser: false, specs: ['plain.spec.ts'] });
    expect(runsBrowserScript(files['tests/shoot.spec.ts'], repo(files))).toBe(true);
    expect(runsBrowserScript(files['tests/plain.spec.ts'], repo(files))).toBe(false);
    // A template that can reach a browser script counts, even when the change is to another script it reaches: more runs, never less.
    const named = { ...files, 'tests/named.spec.ts': unit("const run = (name) => spawnSync('node', [`scripts/${name}.mjs`]);") };
    expect(runsBrowserScript(named['tests/named.spec.ts'], repo(named))).toBe(true);
    expect(select(['scripts/plain.mjs'], named)).toMatchObject({ mode: 'list', browser: true, specs: ['named.spec.ts', 'plain.spec.ts'] });
    // Naming the script without running it is no browser.
    expect(runsBrowserScript("const p = 'scripts/shoot.mjs';", repo(files))).toBe(false);
  });

  test('launchesBrowser reads chromium and playwright imports', () => {
    expect(launchesBrowser("import { chromium } from '@playwright/test';")).toBe(true);
    expect(launchesBrowser("import { chromium } from 'playwright';")).toBe(true);
    expect(launchesBrowser("const { chromium } = require('playwright-core');")).toBe(true);
    expect(launchesBrowser('const b = await chromium.launch();')).toBe(true);
    expect(launchesBrowser("import { test } from '@playwright/test';")).toBe(false);
    expect(launchesBrowser("import { readFileSync } from 'node:fs';")).toBe(false);
  });

  test("the real measure-live specs that run a script count as browser specs (#887's hiccup)", () => {
    const files = execFileSync('git', ['ls-files', 'scripts', 'tests'], { encoding: 'utf8' }).split('\n').filter(Boolean);
    const real: Repo = { files, read: (p) => readFileSync(p, 'utf8') };
    for (const spec of ['tests/measure-live-bot-check.spec.ts', 'tests/measure-live-click-chain.spec.ts', 'tests/measure-live-text-sampler.spec.ts', 'tests/measure-live.spec.ts']) {
      expect(usesBrowser(real.read(spec)!), spec).toBe(false);
      expect(runsBrowserScript(real.read(spec)!, real), spec).toBe(true);
    }
    expect(runsBrowserScript(real.read('tests/measure-live-widths-docs.spec.ts')!, real)).toBe(false);
  });

  test('git diff --name-status', () => {
    expect(parseNameStatus('M\ta.ts\nA\tb.ts\nD\tc.ts\nR087\told.ts\tnew.ts\nC100\tx.ts\ty.ts\n')).toEqual([
      { path: 'a.ts' },
      { path: 'b.ts' },
      { path: 'c.ts', deleted: true },
      { path: 'new.ts', previous: 'old.ts' },
      { path: 'y.ts' },
    ]);
  });
});

test.describe("ci.yml's \"What to test?\" step, end to end on a git repository", () => {
  const CHECK = resolve('.github/agents/test-selection-check.ts');

  function run(files: Record<string, string>, change: Record<string, string | null>) {
    const dir = mkdtempSync(join(tmpdir(), 'select-'));
    const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' });
    try {
      git('init', '-q');
      git('config', 'user.email', 'test@example.com');
      git('config', 'user.name', 'test');
      const write = (all: Record<string, string | null>) => {
        for (const [p, text] of Object.entries(all)) {
          if (text === null) rmSync(join(dir, p));
          else {
            mkdirSync(dirname(join(dir, p)), { recursive: true });
            writeFileSync(join(dir, p), text);
          }
        }
      };
      write(files);
      git('add', '-A');
      git('commit', '-qm', 'main');
      write(change);
      git('add', '-A');
      git('commit', '-qm', 'pull request');
      const output = join(dir, 'output.txt');
      const list = join(dir, 'list.txt');
      writeFileSync(output, '');
      execFileSync('node', [CHECK], { cwd: dir, env: { ...process.env, GITHUB_OUTPUT: output, SELECTION_FILE: list, GITHUB_STEP_SUMMARY: '' }, encoding: 'utf8' });
      const out = Object.fromEntries(readFileSync(output, 'utf8').trim().split('\n').map((l) => l.split('=') as [string, string]));
      let listed = '';
      try {
        listed = readFileSync(list, 'utf8');
      } catch {}
      return { out, listed };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  test('an engine change: mode=list, no site, the related spec listed', () => {
    const { out, listed } = run(FIXTURE, { '.github/agents/foo.ts': 'export const foo = 2;\n' });
    expect(out).toEqual({ mode: 'list', site: 'false', browser: 'false', count: '1' });
    expect(listed).toBe('site-agents-bar.spec.ts\n');
  });

  test('a page change: mode=list with the page lines', () => {
    const { out, listed } = run(FIXTURE, { 'src/pages/industries/[slug].astro': '---\n---\n<h1>x</h1>\n' });
    expect(out).toEqual({ mode: 'list', site: 'true', browser: 'true', count: '2' });
    expect(listed).toBe('smoke.spec.ts › /industries/finance/ loads without errors\na11y.spec.ts › /industries/finance/ has no WCAG AA violations\n');
  });

  test('a shared change, or a deleted page: mode=full', () => {
    expect(run(FIXTURE, { 'src/styles/global.css': 'a {}' }).out).toEqual({ mode: 'full' });
    expect(run(FIXTURE, { 'src/pages/industries/[slug].astro': null }).out).toEqual({ mode: 'full' });
  });

  test('no git history to compare (a shallow clone of one commit): mode=full', () => {
    const dir = mkdtempSync(join(tmpdir(), 'select-'));
    try {
      execFileSync('git', ['init', '-q'], { cwd: dir });
      const output = join(dir, 'output.txt');
      writeFileSync(output, '');
      execFileSync('node', [CHECK], { cwd: dir, env: { ...process.env, GITHUB_OUTPUT: output, SELECTION_FILE: join(dir, 'l.txt'), GITHUB_STEP_SUMMARY: '' }, stdio: 'pipe' });
      expect(readFileSync(output, 'utf8')).toBe('mode=full\n');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
