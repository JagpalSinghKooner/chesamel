import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BOT_CHECK_TEXT, SETTLE, WAITS, timingsFrom } from '../scripts/measure-live/load.mjs';

// #557: live chesamel.com sometimes answers a runner with a bot check
// ("Please wait while your request is being verified...") instead of the
// page. The measuring scripts spot it, wait and load the page again a few
// times, then fail with a plain message naming the bot check. They run
// against small local fixtures (BASE=file://…), with the waits cut to
// milliseconds through BOT_CHECK_WAITS and BOT_CHECK_SETTLE.

const OUT = 'scripts/measure-live/out';
const CHECK = `<!doctype html><title>Verifying</title><p>${BOT_CHECK_TEXT}...</p>`;
const PAGE = '<!doctype html><title>Page</title><header>Head</header><main><h1>The page</h1><p>Words.</p></main><footer>Foot</footer>';
const site = mkdtempSync(join(tmpdir(), 'measure-live-557-'));
// Always the bot check.
writeFileSync(join(site, 'blocked.html'), CHECK);
// The bot check on the first load only: window.name lasts across loads in one tab.
writeFileSync(
  join(site, 'once.html'),
  `<!doctype html><title>Page</title><body><script>
    if (window.name !== 'seen') {
      window.name = 'seen';
      document.body.innerHTML = '<p>${BOT_CHECK_TEXT}...</p>';
    } else {
      document.body.innerHTML = '<header>Head</header><main><h1>The page</h1><p>Words.</p></main><footer>Foot</footer>';
    }
  </script></body>`,
);
// A bot check that passes by itself after a moment, moving to the page.
writeFileSync(join(site, 'page.html'), PAGE);
writeFileSync(join(site, 'passes.html'), `${CHECK}<script>setTimeout(() => location.replace('page.html'), 400)</script>`);
const BASE = pathToFileURL(site).href;

const tags: string[] = [];
const run = (script: string, args: string[], waits = '100,100', settle = '300') => {
  const tag = `test-557-${Math.random().toString(36).slice(2, 8)}`;
  tags.push(tag);
  const r = spawnSync('node', [`scripts/measure-live/${script}`, ...args], {
    encoding: 'utf8',
    env: { ...process.env, BASE, TAG: tag, WIDTHS: '1440', BOT_CHECK_WAITS: waits, BOT_CHECK_SETTLE: settle },
    timeout: 90_000,
  });
  return { ...r, tag };
};

test.afterAll(() => {
  for (const tag of tags) {
    for (const dir of [`${OUT}/${tag}`, `${OUT}/shots/${tag}`, `${OUT}/colours/${tag}`, `${OUT}/text/${tag}`]) rmSync(dir, { recursive: true, force: true });
  }
  rmSync(site, { recursive: true, force: true });
});

test('the defaults: 4 tries, 30s, 60s then 120s apart, each given 15s to pass by itself', () => {
  expect(WAITS).toEqual([30_000, 60_000, 120_000]);
  expect(SETTLE).toBe(15_000);
  expect(timingsFrom({})).toEqual({ waits: WAITS, settle: SETTLE });
  expect(timingsFrom({ BOT_CHECK_WAITS: '', BOT_CHECK_SETTLE: '0' })).toEqual({ waits: [], settle: 0 });
  expect(() => timingsFrom({ BOT_CHECK_WAITS: 'soon' })).toThrow('Bad bot-check timing');
});

for (const script of ['measure.mjs', 'colours.mjs', 'shots.mjs', 'motion.mjs', 'text.mjs']) {
  test(`${script}: a bot check on every try fails plainly, naming it, and writes nothing`, () => {
    const r = run(script, ['/blocked.html']);
    expect(r.status, r.stderr).toBe(1);
    // One line per wait, then the plain message.
    expect(r.stderr.match(/live answered with its bot check \(try \d of 3\); waiting/g)).toHaveLength(2);
    expect(r.stderr).toContain(`with its bot check ("${BOT_CHECK_TEXT}...") instead of the page, on all 3 tries`);
    expect(r.stderr).toContain('nothing was measured');
    // No stack trace, and no measuring of the bot check as if it were the page.
    expect(r.stderr).not.toMatch(/\n\s+at /);
    for (const dir of [`${OUT}/${r.tag}`, `${OUT}/shots/${r.tag}`, `${OUT}/colours/${r.tag}`, `${OUT}/text/${r.tag}`]) {
      expect(existsSync(`${dir}/blocked.html_1440.txt`), dir).toBe(false);
      expect(existsSync(`${dir}/blocked.html_1440_0.png`), dir).toBe(false);
      expect(existsSync(`${dir}/blocked.html.txt`), dir).toBe(false);
    }
  });
}

test('measure.mjs: a bot check on the first try only is retried, and the page is measured', () => {
  const r = run('measure.mjs', ['/once.html']);
  expect(r.status, r.stderr).toBe(0);
  expect(r.stderr).toContain('live answered with its bot check (try 1 of 3)');
  expect(r.stderr).toContain('let the page through on try 2');
  expect(existsSync(`${OUT}/${r.tag}/once.html_1440.txt`)).toBe(true);
});

test('text.mjs: a bot check that passes by itself needs no retry', () => {
  const r = run('text.mjs', ['/passes.html'], '', '5000');
  expect(r.status, r.stderr).toBe(0);
  expect(r.stderr).not.toContain('waiting');
  const text = readFileSync(`${OUT}/text/${r.tag}/passes.html.txt`, 'utf8');
  expect(text).toContain('The page');
  expect(text).not.toContain(BOT_CHECK_TEXT);
});

test('a page with no bot check loads once, with nothing said', () => {
  const r = run('text.mjs', ['/page.html'], '', '0');
  expect(r.status, r.stderr).toBe(0);
  expect(r.stderr).toBe('');
});
