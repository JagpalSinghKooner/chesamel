import { test, expect } from '@playwright/test';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from '../scripts/measure-live/args.mjs';

// #311: motion.mjs --click given more than once is a chain: it clicks one
// element per selector, in order (open a control, then pick an option), and
// prints the address and what changed after each click. It runs against a
// small local fixture served from this test, never the network: a "Sorting"
// control like live's Careers one, whose options are hidden until it opens.

const CARDS = ['Account Director', 'Project Manager', 'Programme Manager'];

// Live's kind: a <span> control and <li> options that change the address
// with pushState and reorder the cards in place. Ours: options as links that
// load the page again at ?sort=…; one option sends the page elsewhere.
const sorting = `<!doctype html><title>Careers</title>
<style>
  body { margin: 0; padding: 40px; font: 16px sans-serif; }
  .dropdown { visibility: hidden; opacity: 0; transition: opacity 200ms linear, visibility 200ms linear; width: 200px; height: 120px; }
  .dropdown.open { visibility: visible; opacity: 1; }
  .dropdown li { height: 24px; }
  .card { height: 40px; width: 300px; }
</style>
<h1>Careers</h1>
<span class="sort-term">New</span>
<ul class="dropdown">
  <li class="dropdown-item" data-sort="new">New</li>
  <li class="dropdown-item" data-sort="old">Old</li>
  <li class="dropdown-item"><a class="reload" href="?sort=az">A-Z</a></li>
  <li class="dropdown-item"><a class="away" href="/other.html">Elsewhere</a></li>
  <li class="dropdown-item" data-go="1">Go</li>
</ul>
<div class="grid"></div>
<script>
  const cards = ${JSON.stringify(CARDS)};
  const sort = new URLSearchParams(location.search).get('sort');
  const draw = (order) => {
    document.querySelector('.grid').innerHTML = order.map((t) => '<div class="card"><p>' + t + '</p></div>').join('');
  };
  draw(sort === 'old' ? [...cards].reverse() : sort === 'az' ? [...cards].sort() : cards);
  const list = document.querySelector('.dropdown');
  document.querySelector('.sort-term').addEventListener('click', () => list.classList.toggle('open'));
  list.addEventListener('click', (e) => {
    const li = e.target.closest('li[data-sort], li[data-go]');
    if (!li) return;
    if (li.dataset.go) { location.href = '/other.html'; return; }
    history.pushState(null, '', '?sort=' + li.dataset.sort);
    draw(li.dataset.sort === 'old' ? [...cards].reverse() : cards);
    list.classList.remove('open');
  });
</script>`;

const site = mkdtempSync(join(tmpdir(), 'measure-chain-'));
writeFileSync(join(site, 'sorting.html'), sorting);
writeFileSync(join(site, 'other.html'), '<!doctype html><p>Another page entirely</p>');

let server: Server;
let BASE = '';
test.beforeAll(async () => {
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

const OUT = 'scripts/measure-live/out';
const tags: string[] = [];
const run = (args: string[]) =>
  new Promise<{ status: number | null; stderr: string; text: string }>((done) => {
    const tag = `test-311-${Math.random().toString(36).slice(2, 8)}`;
    tags.push(tag);
    // Async, so this process's server can answer the script's requests.
    const child = spawn('node', ['scripts/measure-live/motion.mjs', '--select=h1', ...args, '/sorting.html'], {
      env: { ...process.env, BASE, TAG: tag, WIDTHS: '1440' },
    });
    let stderr = '';
    child.stderr.on('data', (d) => (stderr += d));
    const timer = setTimeout(() => child.kill(), 150_000);
    child.on('close', (status) => {
      clearTimeout(timer);
      const file = `${OUT}/${tag}/sorting.html_1440_motion.txt`;
      const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
      done({ status, stderr, text: text.slice(text.indexOf('## Click chain')) });
    });
  });

test.afterAll(async () => {
  for (const tag of tags) rmSync(`${OUT}/${tag}`, { recursive: true, force: true });
  await new Promise((done) => server.close(done));
  rmSync(site, { recursive: true, force: true });
});

test.describe.configure({ timeout: 180_000 });

test('a repeatable option comes back in order; any other option given twice is refused', () => {
  const env = { BASE: 'https://chesamel.com' };
  const click = (argv: string[]) => (parse(argv, env, ['click+']).options as Record<string, unknown>).click;
  expect(click(['--click=.a', '/x/'])).toBe('.a');
  expect(click(['--click=.a', '--click=li:nth-child(2)', '/x/'])).toEqual(['.a', 'li:nth-child(2)']);
  expect(() => parse(['--select=a', '--select=b', '/x/'], env, ['select', 'click+'])).toThrow('--select given twice');
  expect(() => parse(['--click=a', '--click=b', '/x/'], env, ['click'])).toThrow('--click given twice');
  // The marker is no part of the name.
  expect(() => parse(['--click+=a', '/x/'], env, ['click+'])).toThrow('Unknown option --click+: use --click.');
});

test('an empty selector anywhere in the chain is refused', async () => {
  const r = await run(['--click=.sort-term', '--click=']);
  expect(r.status).toBe(1);
  expect(r.stderr).toContain('--click needs a CSS selector');
});

test('open the control, then pick an option: the address and what changed after each click', async () => {
  const r = await run(['--click=.sort-term', '--click=li[data-sort="old"]']);
  expect(r.status, r.stderr).toBe(0);
  expect(r.text).toContain('## Click chain: ".sort-term" then "li[data-sort=\\"old\\"]"');
  expect(r.text).toMatch(/address before: http:\/\/127\.0\.0\.1:\d+\/sorting\.html\n/);

  // 1: the list, hidden until now, appears with its timing; the address stays.
  const one = r.text.slice(r.text.indexOf('1. .sort-term'), r.text.indexOf('\n2. '));
  expect(one).toContain('1. .sort-term <span sort-term> "New":');
  expect(one).toMatch(/address: http:\/\/127\.0\.0\.1:\d+\/sorting\.html\n/);
  expect(one).toContain('wait 200ms after click');
  expect(one).toContain('appeared: <ul dropdown.open> box');
  expect(one).toContain('text: "New Old A-Z Elsewhere Go"');
  // Opening a list that repeats "New" moves no card.
  expect(one).not.toContain('new order');

  // 2: the option, found once the list shows, changes the address and the card order.
  const two = r.text.slice(r.text.indexOf('2. '));
  expect(two).toContain('2. li[data-sort="old"] <li dropdown-item> "Old":');
  expect(two).toMatch(/address: http:\/\/127\.0\.0\.1:\d+\/sorting\.html\?sort=old\n/);
  expect(two).toContain('disappeared: <ul dropdown> box');
  expect(two).toContain(`text in a new order, from "${CARDS[0]}"; now:\n    "${CARDS[2]}"\n    "${CARDS[1]}"\n    "${CARDS[0]}"`);
  expect(two).not.toContain('loaded again');
  expect(r.text).toContain('(2 of 2 clicked)');
});

test('an option that loads the page again at another query is followed, and its text compared', async () => {
  const r = await run(['--click=.sort-term', '--click=a.reload']);
  expect(r.status, r.stderr).toBe(0);
  const two = r.text.slice(r.text.indexOf('2. '));
  expect(two).toContain('2. a.reload <a reload> "A-Z":');
  expect(two).toMatch(/address: http:\/\/127\.0\.0\.1:\d+\/sorting\.html\?sort=az\n {2}the page loaded again at this address\n/);
  expect(two).not.toContain('stopped a navigation');
  // The list is closed on the new page; the cards are in A-Z order.
  expect(two).toContain('text disappeared: "Elsewhere"');
  expect(two).toContain(`text in a new order, from "${CARDS[1]}"; now:\n    "${CARDS[2]}"\n    "${CARDS[1]}"`);
  expect(r.text).toContain('(2 of 2 clicked)');
});

test('a link to another page stops the chain, and a script sending the page away is stopped', async () => {
  const away = await run(['--click=.sort-term', '--click=a.away', '--click=li[data-sort="old"]']);
  expect(away.status, away.stderr).toBe(0);
  expect(away.text).toContain('2. a.away <a away> "Elsewhere": a link to another page (/other.html), not followed; the chain stopped');
  expect(away.text).not.toContain('Another page');
  expect(away.text).toContain('(1 of 3 clicked)');

  const go = await run(['--click=.sort-term', '--click=li[data-go]']);
  expect(go.status, go.stderr).toBe(0);
  expect(go.text).toMatch(/2\. li\[data-go\] <li dropdown-item> "Go":\n {2}stopped a navigation to http:\/\/127\.0\.0\.1:\d+\/other\.html\n {2}address: http:\/\/127\.0\.0\.1:\d+\/sorting\.html\n/);
  expect(go.text).not.toContain('Another page');
  expect(go.text).toContain('(2 of 2 clicked)');
});

test('an option that never shows stops the chain', async () => {
  // Without opening the list first, its options stay hidden.
  const r = await run(['--click=li[data-sort="old"]', '--click=.sort-term']);
  expect(r.status, r.stderr).toBe(0);
  expect(r.text).toContain('1. li[data-sort="old"]: nothing visible matches it; the chain stopped');
  expect(r.text).toContain('(0 of 2 clicked)');
});
