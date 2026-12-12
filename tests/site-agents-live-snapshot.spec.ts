import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { pages } from './pages';
import { BOT_CHECK_TEXT } from '../scripts/measure-live/load.mjs';
import { MEASURE_WIDTHS, READ_LOG, SHOT_WIDTHS, SNAPSHOT_RAW, copySource, isReading, pageName } from '../scripts/measure-live/snapshot.mjs';
import { BOT, captureCommands, complete, nextManifest, pagesFrom, pagesToRefresh, pushUrl, redact } from '../scripts/live-snapshot.mjs';

// #1122: live's bot check blocks the runners for long spells, past #557's
// retries. The Mac saves what the measure-live scripts read from live on the
// `live-snapshot` branch (node scripts/live-snapshot.mjs), and a script that
// still meets the bot check reads that copy instead, says so with its date,
// and the run carries on. The scripts run against small local fixtures
// (BASE=file://…), the copy read from a local folder (LIVE_SNAPSHOT) and the
// refresh pushing to a local bare repository (LIVE_SNAPSHOT_REMOTE).

test.describe.configure({ mode: 'serial' });

const OUT = 'scripts/measure-live/out';
const CHECK = `<!doctype html><title>Verifying</title><p>${BOT_CHECK_TEXT}...</p>`;
const PAGE = (words: string) => `<!doctype html><title>Page</title><header>Head</header><main><h1>${words}</h1><p>Words.</p></main><footer>Foot</footer>`;
const tmp = mkdtempSync(join(tmpdir(), 'live-snapshot-1122-'));
// "Live" as the Mac sees it, and as a blocked runner sees it.
const open = join(tmp, 'open');
const blocked = join(tmp, 'blocked');
mkdirSync(open);
mkdirSync(blocked);
writeFileSync(join(open, 'page.html'), PAGE('The page'));
writeFileSync(join(open, 'other.html'), PAGE('The other page'));
writeFileSync(join(open, 'check.html'), CHECK);
for (const f of ['page.html', 'other.html', 'two.html']) writeFileSync(join(blocked, f), CHECK);

const tags: string[] = [];
const node = (script: string, args: string[], env: Record<string, string>) => {
  const tag = `test-1122-${Math.random().toString(36).slice(2, 8)}`;
  tags.push(tag);
  const r = spawnSync('node', [script, ...args], {
    encoding: 'utf8',
    env: { ...process.env, TAG: tag, BOT_CHECK_WAITS: '', BOT_CHECK_SETTLE: '300', ...env },
    timeout: 170_000,
  });
  return { ...r, tag };
};
const git = (...args: string[]) => spawnSync('git', args, { encoding: 'utf8' });

test.afterAll(() => {
  for (const tag of tags) {
    for (const dir of [`${OUT}/${tag}`, `${OUT}/shots/${tag}`, `${OUT}/colours/${tag}`, `${OUT}/text/${tag}`]) rmSync(dir, { recursive: true, force: true });
  }
  rmSync(tmp, { recursive: true, force: true });
});

test('the refresh reads every page in tests/pages.ts', () => {
  const listed = pagesFrom(readFileSync('tests/pages.ts', 'utf8'));
  expect(listed).toEqual(pages);
  // A comment with an apostrophe ("Live's News listing") never becomes a page.
  expect(pagesFrom("export const pages = [\n  '/',\n  // Live's list, 'quoted'\n  '/a/',\n];")).toEqual(['/', '/a/']);
});

test('the refresh reads each page with the four saved scripts, at the copy widths, as itself', () => {
  expect(captureCommands('/who-we-are/')).toEqual([
    ['text.mjs', '--tag=snapshot', '/who-we-are/'],
    ['measure.mjs', '--tag=snapshot', '--widths=390,640,768,1024,1280,1440', '/who-we-are/'],
    ['colours.mjs', '--tag=snapshot', '--widths=390,1440', '/who-we-are/'],
    ['shots.mjs', '--tag=snapshot', '--widths=390,1440', '/who-we-are/'],
  ]);
  // The defaults and Tailwind's breakpoints.
  expect(MEASURE_WIDTHS).toEqual([390, 640, 768, 1024, 1280, 1440]);
  expect(SHOT_WIDTHS).toEqual([390, 1440]);
  // The refresh reads live itself, never the copy.
  expect(readFileSync('scripts/live-snapshot.mjs', 'utf8')).toContain("LIVE_SNAPSHOT_OFF: '1'");
});

test('the copy applies to live only, never our build or a Preview', () => {
  expect(copySource('https://chesamel.com', {})).toEqual({ url: SNAPSHOT_RAW });
  expect(copySource('https://www.chesamel.com', {})).toEqual({ url: SNAPSHOT_RAW });
  expect(SNAPSHOT_RAW).toBe('https://raw.githubusercontent.com/JagpalSinghKooner/chesamel/live-snapshot');
  expect(copySource('http://localhost:4322', {})).toBeNull();
  expect(copySource('https://0123abcd.chesamel.pages.dev', {})).toBeNull();
  expect(copySource('https://chesamel.com', { LIVE_SNAPSHOT_OFF: '1' })).toBeNull();
  expect(copySource('file:///x', { LIVE_SNAPSHOT: '/copy' })).toEqual({ dir: '/copy' });
});

test('readings are matched by page and width exactly', () => {
  expect(pageName('/')).toBe('home');
  expect(isReading('text/who-we-are.txt', 'text', '/who-we-are/', null)).toBe(true);
  expect(isReading('measure/who-we-are_390.txt', 'measure', '/who-we-are/', 390)).toBe(true);
  expect(isReading('measure/who-we-are_390.txt', 'measure', '/who-we-are/', 1440)).toBe(false);
  expect(isReading('colours/home_1440.txt', 'colours', '/', 1440)).toBe(true);
  expect(isReading('shots/home_1440_3.png', 'shots', '/', 1440)).toBe(true);
  expect(isReading('shots/home_1440_x.png', 'shots', '/', 1440)).toBe(false);
  expect(isReading('shots/who-we-are_our-team_1440_0.png', 'shots', '/who-we-are/', 1440)).toBe(false);
  const all = ['text/a.txt', ...MEASURE_WIDTHS.map((w) => `measure/a_${w}.txt`), ...SHOT_WIDTHS.flatMap((w) => [`colours/a_${w}.txt`, `shots/a_${w}_0.png`])];
  expect(complete('/a/', all)).toBe(true);
  expect(complete('/a/', all.filter((f) => f !== 'measure/a_768.txt'))).toBe(false);
});

test('the manifest keeps pages not refreshed, and drops pages gone from tests/pages.ts on a full refresh', () => {
  const old = { pages: { '/a/': { captured: 'old', files: ['text/a.txt'] }, '/gone/': { captured: 'old', files: [] } } };
  const fresh = { '/b/': { captured: 'new', files: ['text/b.txt'] } };
  expect(Object.keys(nextManifest(old, fresh, { all: false, listed: ['/a/', '/b/'] }).pages)).toEqual(['/a/', '/b/', '/gone/']);
  expect(Object.keys(nextManifest(old, fresh, { all: true, listed: ['/a/', '/b/'] }).pages)).toEqual(['/a/', '/b/']);
  expect(nextManifest(null, fresh, { all: true, listed: ['/b/'] }).pages['/b/'].captured).toBe('new');
});

test('a token never reaches the screen', () => {
  expect(redact("fatal: unable to access 'https://x-access-token:ghs_abc123@github.com/x.git'")).toBe("fatal: unable to access 'https://x-access-token:***@github.com/x.git'");
});

// A hand-made copy, as the refresh writes it, for the fallback tests.
const copy = join(tmp, 'copy');
const CAPTURED = '2026-12-09T10:04:31.000Z';
mkdirSync(join(copy, 'text'), { recursive: true });
mkdirSync(join(copy, 'measure'));
mkdirSync(join(copy, 'colours'));
mkdirSync(join(copy, 'shots'));
writeFileSync(join(copy, 'text/page.html.txt'), '# https://chesamel.com/page.html\n\nH1: The saved page\n');
writeFileSync(join(copy, 'text/two.html.txt'), '# https://chesamel.com/two.html\n\nH1: The second saved page\n');
writeFileSync(join(copy, 'measure/page.html_1440.txt'), '/page.html @ 1440px, saved\n');
writeFileSync(join(copy, 'colours/page.html_1440.txt'), '/page.html @ 1440px\ntext 0,0,0 saved\n');
writeFileSync(join(copy, 'shots/page.html_1440_0.png'), 'png 0');
writeFileSync(join(copy, 'shots/page.html_1440_1.png'), 'png 1');
const files = ['text/page.html.txt', 'measure/page.html_1440.txt', 'colours/page.html_1440.txt', 'shots/page.html_1440_0.png', 'shots/page.html_1440_1.png'];
writeFileSync(
  join(copy, 'snapshot.json'),
  JSON.stringify({ pages: { '/page.html': { captured: CAPTURED, files }, '/two.html': { captured: CAPTURED, files: ['text/two.html.txt'] } } }),
);
const BLOCKED = pathToFileURL(blocked).href;

for (const [script, kind, file] of [
  ['text.mjs', 'text', 'page.html.txt'],
  ['measure.mjs', 'measure', 'page.html_1440.txt'],
  ['colours.mjs', 'colours', 'page.html_1440.txt'],
] as const) {
  test(`${script}: blocked after its retries, it reads the saved copy, names its date and finishes`, () => {
    const r = node(`scripts/measure-live/${script}`, ['/page.html'], { BASE: BLOCKED, LIVE_SNAPSHOT: copy, WIDTHS: '1440' });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stderr).toContain('instead of the page');
    expect(r.stderr).toContain('Reading the saved copy of live instead');
    expect(r.stdout).toContain(`Used the saved copy of live, captured 2026-12-09 10:04 UTC, for /page.html`);
    const dir = { text: `${OUT}/text/${r.tag}`, measure: `${OUT}/${r.tag}`, colours: `${OUT}/colours/${r.tag}` }[kind];
    const out = readFileSync(`${dir}/${file}`, 'utf8');
    // Marked as the copy on its first line, then the saved reading as it was.
    expect(out.split('\n')[0]).toBe("# Saved copy of live, captured 2026-12-09 10:04 UTC: live's bot check blocked this run, so this was read from the copy, not live (#1122).");
    expect(out).toContain('saved');
  });
}

test('shots.mjs: blocked, it copies the saved screenshots, only the segments asked for', () => {
  const r = node('scripts/measure-live/shots.mjs', ['--widths=1440', '--only=1', '/page.html'], { BASE: BLOCKED, LIVE_SNAPSHOT: copy });
  expect(r.status, r.stderr).toBe(0);
  expect(r.stdout).toContain('captured 2026-12-09 10:04 UTC, for /page.html at 1440px (shots): page.html_1440_1.png');
  expect(readFileSync(`${OUT}/shots/${r.tag}/page.html_1440_1.png`, 'utf8')).toBe('png 1');
  expect(existsSync(`${OUT}/shots/${r.tag}/page.html_1440_0.png`)).toBe(false);
});

test('once blocked, later pages in the run go straight to the copy, with no more retries', () => {
  const r = node('scripts/measure-live/text.mjs', ['/page.html', '/two.html'], { BASE: BLOCKED, LIVE_SNAPSHOT: copy, BOT_CHECK_WAITS: '100' });
  expect(r.status, r.stderr).toBe(0);
  // One page's retries only.
  expect(r.stderr.match(/live answered with its bot check \(try 1 of 2\)/g)).toHaveLength(1);
  expect(r.stdout).toContain('for /two.html (text)');
  expect(readFileSync(`${OUT}/text/${r.tag}/two.html.txt`, 'utf8')).toContain('The second saved page');
});

test('a width or page the copy lacks is named plainly; the rest is still copied', () => {
  const r = node('scripts/measure-live/measure.mjs', ['--widths=1440,390', '/page.html', '/other.html'], { BASE: BLOCKED, LIVE_SNAPSHOT: copy });
  expect(r.status).toBe(1);
  expect(r.stdout).toContain('for /page.html at 1440px (measure)');
  expect(r.stderr).toContain('The saved copy of live has no measure reading of /page.html at 390px (it has measure/page.html_1440.txt, captured 2026-12-09 10:04 UTC)');
  expect(r.stderr).toContain("The saved copy of live has no measure reading of /other.html at 1440px (that page isn't in it)");
  expect(r.stderr).toContain('"Unverified:"');
  expect(existsSync(`${OUT}/${r.tag}/page.html_1440.txt`)).toBe(true);
});

test('no copy to read is named plainly, never a stack trace', () => {
  const r = node('scripts/measure-live/text.mjs', ['/page.html'], { BASE: BLOCKED, LIVE_SNAPSHOT: join(tmp, 'nothing') });
  expect(r.status).toBe(1);
  expect(r.stderr).toContain("The saved copy of live couldn't be read");
  expect(r.stderr).not.toMatch(/\n\s+at /);
});

test('the Mac refresh commits as chesamel-bot on top of the branch, keeps other pages, and a blocked page keeps its copy', () => {
  test.setTimeout(400_000);
  const bare = join(tmp, 'remote.git');
  expect(git('init', '--quiet', '--bare', bare).status).toBe(0);
  const env = { BASE: pathToFileURL(open).href, LIVE_SNAPSHOT_REMOTE: bare };

  const first = node('scripts/live-snapshot.mjs', ['/page.html'], env);
  expect(first.status, first.stderr).toBe(0);
  expect(first.stdout).toContain('Pushed');
  const head1 = git('--git-dir', bare, 'rev-parse', 'live-snapshot').stdout.trim();
  const log = git('--git-dir', bare, 'log', '-1', '--format=%an <%ae>%n%cn%n%s', 'live-snapshot').stdout.split('\n');
  expect(log[0]).toBe(`${BOT.name} <${BOT.email}>`);
  expect(log[1]).toBe(BOT.name);
  expect(log[2]).toMatch(/^Saved copy of live: 1 page read on \d{4}-\d{2}-\d{2} \(#1122\) \[CF-Pages-Skip\]$/);
  const tree = git('--git-dir', bare, 'ls-tree', '-r', '--name-only', 'live-snapshot').stdout.trim().split('\n');
  expect(tree).toEqual(
    [
      'snapshot.json',
      'text/page.html.txt',
      ...MEASURE_WIDTHS.map((w) => `measure/page.html_${w}.txt`),
      ...SHOT_WIDTHS.flatMap((w) => [`colours/page.html_${w}.txt`, `shots/page.html_${w}_0.png`]),
    ].sort(),
  );
  const manifest = JSON.parse(git('--git-dir', bare, 'show', 'live-snapshot:snapshot.json').stdout);
  expect(manifest.pages['/page.html'].files).toEqual(tree.filter((f) => f !== 'snapshot.json').sort());
  expect(Date.parse(manifest.pages['/page.html'].captured)).toBeGreaterThan(Date.now() - 600_000);

  // A second page: a fast-forward on the first, which it keeps.
  const second = node('scripts/live-snapshot.mjs', ['/other.html'], env);
  expect(second.status, second.stderr).toBe(0);
  expect(git('--git-dir', bare, 'rev-parse', 'live-snapshot^').stdout.trim()).toBe(head1);
  const both = JSON.parse(git('--git-dir', bare, 'show', 'live-snapshot:snapshot.json').stdout);
  expect(Object.keys(both.pages)).toEqual(['/other.html', '/page.html']);
  expect(both.pages['/page.html']).toEqual(manifest.pages['/page.html']);
  const head2 = git('--git-dir', bare, 'rev-parse', 'live-snapshot').stdout.trim();

  // The bot check on the Mac too: nothing read, nothing pushed, the copy kept.
  const third = node('scripts/live-snapshot.mjs', ['/check.html'], env);
  expect(third.status).toBe(1);
  expect(third.stderr).toContain('nothing was pushed');
  expect(git('--git-dir', bare, 'rev-parse', 'live-snapshot').stdout.trim()).toBe(head2);

  // And a blocked runner reads what the Mac saved.
  const saved = join(tmp, 'saved');
  mkdirSync(saved);
  expect(spawnSync('git', ['--git-dir', bare, '--work-tree', saved, 'checkout', 'live-snapshot', '--', '.'], { cwd: saved }).status).toBe(0);
  const r = node('scripts/measure-live/text.mjs', ['/page.html'], { BASE: BLOCKED, LIVE_SNAPSHOT: saved });
  expect(r.status, r.stderr).toBe(0);
  expect(readFileSync(`${OUT}/text/${r.tag}/page.html.txt`, 'utf8')).toContain('The page');
});

// #1126: a runner that reaches live refreshes the saved copy of the pages it
// read. The measure-live scripts note each page they read from live itself;
// a job with no model re-reads those pages from main's code (never the
// model's files) and pushes them, only when the copy of them is old.

test('a script notes each page it read from live itself, never one it read from the copy', () => {
  const log = join(tmp, 'read-live-a.txt');
  const read = node('scripts/measure-live/text.mjs', ['/page.html'], { BASE: pathToFileURL(open).href, LIVE_SNAPSHOT: copy, LIVE_READ_LOG: log });
  expect(read.status, read.stderr).toBe(0);
  expect(readFileSync(log, 'utf8')).toBe('/page.html\n');
  const blockedLog = join(tmp, 'read-live-b.txt');
  const r = node('scripts/measure-live/text.mjs', ['/page.html'], { BASE: BLOCKED, LIVE_SNAPSHOT: copy, LIVE_READ_LOG: blockedLog });
  expect(r.status, r.stderr).toBe(0);
  expect(existsSync(blockedLog)).toBe(false);
  // Not live (our build, a Preview): no copy applies, so nothing is noted.
  const ours = join(tmp, 'read-live-c.txt');
  const o = node('scripts/measure-live/text.mjs', ['/page.html'], { BASE: pathToFileURL(open).href, LIVE_READ_LOG: ours });
  expect(o.status, o.stderr).toBe(0);
  expect(existsSync(ours)).toBe(false);
  // The default log sits in the ignored output folder.
  expect(READ_LOG.replace(/\\/g, '/')).toMatch(/scripts\/measure-live\/out\/read-live\.txt$/);
});

test('a runner refreshes only listed pages it read, once each, and only when their copy is old', () => {
  const now = Date.parse('2026-12-12T12:00:00Z');
  const manifest = { pages: { '/fresh/': { captured: '2026-12-10T00:00:00Z', files: [] }, '/old/': { captured: '2026-12-01T00:00:00Z', files: [] } } };
  const listed = ['/', '/fresh/', '/old/', '/missing/'];
  const r = pagesToRefresh({ read: '/old/\n/fresh/\n/old/\n\n/evil/\n/missing/\n', listed, manifest, olderThanDays: 7, now });
  expect(r.pages).toEqual(['/old/', '/missing/']);
  expect(r.dropped).toEqual(['/evil/']);
  expect(r.fresh).toEqual(['/fresh/']);
  // No age given: every listed page read.
  expect(pagesToRefresh({ read: '/fresh/\n', listed, manifest, olderThanDays: null, now }).pages).toEqual(['/fresh/']);
  // No copy yet: every listed page read is due.
  expect(pagesToRefresh({ read: '/fresh/\n', listed, manifest: null, olderThanDays: 7, now }).pages).toEqual(['/fresh/']);
  // Nothing read: nothing, never every page.
  expect(pagesToRefresh({ read: '', listed, manifest, olderThanDays: 7, now }).pages).toEqual([]);
  // A bad capture date counts as old.
  expect(pagesToRefresh({ read: '/x/\n', listed: ['/x/'], manifest: { pages: { '/x/': { captured: 'nonsense', files: [] } } }, olderThanDays: 7, now }).pages).toEqual(['/x/']);
});

test('the push address uses a runner token when given one, the Keychain otherwise', () => {
  expect(pushUrl({ LIVE_SNAPSHOT_TOKEN: 'ghs_abc' })).toBe('https://x-access-token:ghs_abc@github.com/JagpalSinghKooner/chesamel.git');
  expect(pushUrl({ LIVE_SNAPSHOT_REMOTE: '/bare', LIVE_SNAPSHOT_TOKEN: 'ghs_abc' })).toBe('/bare');
});

test('the runner refresh: plans, pushes the old pages it read, then has nothing to do', () => {
  test.setTimeout(400_000);
  const bare = join(tmp, 'runner.git');
  expect(git('init', '--quiet', '--bare', bare).status).toBe(0);
  const pagesFile = join(tmp, 'pages.ts');
  writeFileSync(pagesFile, "export const pages = [\n  '/page.html',\n  '/other.html',\n];\n");
  const log = join(tmp, 'read-live-runner.txt');
  writeFileSync(log, '/page.html\n/page.html\n/not-listed/\n');
  const env = { BASE: pathToFileURL(open).href, LIVE_SNAPSHOT_REMOTE: bare, LIVE_SNAPSHOT_PAGES: pagesFile };
  const flags = [`--pages-from=${log}`, '--older-than=7'];

  const plan = node('scripts/live-snapshot.mjs', ['--plan', ...flags], env);
  expect(plan.status, plan.stderr).toBe(0);
  expect(plan.stdout.trim()).toBe('/page.html');
  expect(plan.stderr).toContain("/not-listed/ isn't in tests/pages.ts");
  // The plan reads nothing and pushes nothing.
  expect(git('--git-dir', bare, 'rev-parse', '--verify', '--quiet', 'live-snapshot').status).not.toBe(0);

  const run = node('scripts/live-snapshot.mjs', flags, { ...env, GITHUB_SERVER_URL: 'https://github.com', GITHUB_REPOSITORY: 'o/r', GITHUB_RUN_ID: '42' });
  expect(run.status, run.stderr).toBe(0);
  expect(run.stdout).toContain('Pushed');
  const manifest = JSON.parse(git('--git-dir', bare, 'show', 'live-snapshot:snapshot.json').stdout);
  expect(Object.keys(manifest.pages)).toEqual(['/page.html']);
  expect(git('--git-dir', bare, 'log', '-1', '--format=%b', 'live-snapshot').stdout).toContain('Read on a runner: https://github.com/o/r/actions/runs/42');
  const head = git('--git-dir', bare, 'rev-parse', 'live-snapshot').stdout.trim();

  // Fresh now: nothing to plan, and a run pushes nothing.
  const again = node('scripts/live-snapshot.mjs', ['--plan', ...flags], env);
  expect(again.status, again.stderr).toBe(0);
  expect(again.stdout.trim()).toBe('');
  const none = node('scripts/live-snapshot.mjs', flags, env);
  expect(none.status, none.stderr).toBe(0);
  expect(none.stdout).toContain('Nothing to refresh');
  expect(git('--git-dir', bare, 'rev-parse', 'live-snapshot').stdout.trim()).toBe(head);

  // No log at all (the run read nothing from live): nothing, never every page.
  const missing = node('scripts/live-snapshot.mjs', [`--pages-from=${join(tmp, 'no-such-log.txt')}`], env);
  expect(missing.status, missing.stderr).toBe(0);
  expect(missing.stdout).toContain('Nothing to refresh');
  expect(git('--git-dir', bare, 'rev-parse', 'live-snapshot').stdout.trim()).toBe(head);

  // Pages from a list and from the command line at once is refused.
  const both = node('scripts/live-snapshot.mjs', [`--pages-from=${log}`, '/page.html'], env);
  expect(both.status).toBe(1);
  expect(both.stderr).toContain('not both');
  const bad = node('scripts/live-snapshot.mjs', [`--pages-from=${log}`, '--older-than=soon'], env);
  expect(bad.status).toBe(1);
  expect(bad.stderr).toContain('--older-than');
});
