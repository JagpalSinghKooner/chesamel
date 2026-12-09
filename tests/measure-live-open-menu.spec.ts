import { test, expect, chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// #887: motion.mjs --open=<css> hovers one element to open a menu (as live's
// mega menu opens on hover from 1024px) and keeps it open while it hovers the
// --select elements inside it. Run against a small local fixture served from
// this test, never the network.

const OUT = 'scripts/measure-live/out';

const menu = `<!doctype html><title>Menu</title>
<style>
  body { margin: 0; font: 16px sans-serif; }
  nav { display: flex; gap: 40px; padding: 20px; }
  .item { position: relative; }
  .panel { display: none; position: absolute; top: 100%; left: 0; width: 400px; padding: 20px; background: #eee; }
  .item:hover .panel { display: block; }
  .child { display: block; padding: 8px; color: rgb(0, 0, 0); transition: color 200ms linear; }
  .child:hover { color: rgb(255, 0, 0); }
  main { padding: 200px 20px; }
</style>
<nav>
  <div class="item">
    <a class="parent" href="#what">What we do</a>
    <div class="panel">
      <a class="child" href="#one">First child link</a>
      <a class="child" href="#two">Second child link</a>
    </div>
  </div>
</nav>
<main><h1>Menu page</h1></main>`;

const site = mkdtempSync(join(tmpdir(), 'measure-open-'));
writeFileSync(join(site, 'menu.html'), menu);

let server: Server;
let BASE = '';
test.beforeAll(async () => {
  // motion.mjs launches Chromium in its own process. Since #913 the test
  // selection (.github/agents/test-selection.ts, runsBrowserScript) sees that
  // browser too: this spec spawns a scripts/measure-live/ script, so CI installs
  // it for a run that selects only the measure-live specs. Launching it here
  // first still makes a missing browser fail here, plainly, instead of inside
  // the script (#887).
  const browser = await chromium.launch();
  await browser.close();
  server = createServer((req, res) => {
    const file = join(site, (req.url ?? '/').split('?')[0]);
    if (!file.startsWith(site) || !existsSync(file)) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html' }).end(readFileSync(file));
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  BASE = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

const tags: string[] = [];
const run = (args: string[]) =>
  new Promise<{ status: number | null; stdout: string; stderr: string; tag: string }>((done) => {
    const tag = `test-887-${Math.random().toString(36).slice(2, 8)}`;
    tags.push(tag);
    // Async, so this process's server can answer the script's requests.
    const child = spawn('node', ['scripts/measure-live/motion.mjs', ...args], { env: { ...process.env, BASE, TAG: tag } });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    const timer = setTimeout(() => child.kill(), 150_000);
    child.on('close', (status) => {
      clearTimeout(timer);
      done({ status, stdout, stderr, tag });
    });
  });
const hover = (tag: string, width: number) => {
  const text = readFileSync(`${OUT}/${tag}/menu.html_${width}_motion.txt`, 'utf8');
  return text.slice(text.indexOf('## Hover'));
};

test.afterAll(async () => {
  for (const tag of tags) rmSync(`${OUT}/${tag}`, { recursive: true, force: true });
  await new Promise((done) => server.close(done));
  rmSync(site, { recursive: true, force: true });
});

test.describe.configure({ timeout: 180_000 });

test('--open wants a selector', async () => {
  const r = await run(['--open', '/menu.html']);
  expect(r.status).toBe(1);
  expect(r.stderr).toContain('--open needs a CSS selector');
});

test('without --open, the closed menu\'s links are never hovered', async () => {
  const r = await run(['--select=.child', '--widths=1440', '/menu.html']);
  expect(r.status, r.stderr).toBe(0);
  const text = hover(r.tag, 1440);
  expect(text).toContain('(0 hovered)');
  expect(text).not.toContain('First child link');
});

test('--open keeps the menu open while each link inside it is hovered, from 1024px only', async () => {
  const r = await run(['--open=.parent', '--select=.child, .parent', '--widths=1440,390', '/menu.html']);
  expect(r.status, r.stderr).toBe(0);

  const wide = hover(r.tag, 1440);
  expect(wide).toMatch(/opened by hovering <a parent> "What we do" \(--open=\.parent\), kept open: waited \d+ms/);
  // Each link is read at rest with the menu open, then hovered: the second one
  // too, so the menu stayed open between them.
  for (const name of ['First child link', 'Second child link']) {
    expect(wide).toContain(`<a child> "${name}": color rgb(0, 0, 0) -> rgb(255, 0, 0)`);
  }
  expect(wide).toContain('wait 200ms after hover, 200ms after leave');
  // The --open element itself isn't hovered again as one of them.
  expect(wide).toContain('(2 hovered)');
  expect(wide).not.toContain('menu --open=.parent opened closed');

  // Narrower than 1024px it isn't used, and the menu stays shut.
  const narrow = hover(r.tag, 390);
  expect(narrow).toContain('--open=.parent not used at 390px: live opens menus on hover only from 1024px');
  expect(narrow).not.toContain('First child link');
});

test('--open that matches nothing visible says so', async () => {
  const r = await run(['--open=.missing', '--select=.child', '--widths=1440', '/menu.html']);
  expect(r.status, r.stderr).toBe(0);
  const text = hover(r.tag, 1440);
  expect(text).toContain('--open=.missing: nothing visible matches it, so nothing was opened');
  expect(text).toContain('(0 hovered)');
});
