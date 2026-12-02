import { test, expect } from '@playwright/test';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';

// #159: motion.mjs --click and text.mjs --click open what a page loads only on
// a click (as live's Founders' bios do), and never follow a link to another
// page. They run against a small local fixture served from this test, never
// the network: each bio is fetched on its click, as on live.

const OUT = 'scripts/measure-live/out';
const BIO = (n: number) =>
  `Founder ${n} bio. ${'This sentence only loads after Read full bio is clicked, so the measuring scripts never saw it before. '.repeat(3)}`;

const team = `<!doctype html><title>Team</title>
<style>
  body { margin: 0; padding: 40px; font: 16px sans-serif; }
  .card { height: 100px; width: 300px; margin: 10px; }
  .bio-modal { position: fixed; left: 400px; top: 40px; width: 400px; height: 300px; background: #3a2e8e; color: #fff; opacity: 0; transition: opacity 200ms linear; }
  .bio-modal.open { opacity: 1; transition: opacity 300ms ease 100ms; }
  .faq-panel { width: 300px; height: 60px; background: #eee; }
</style>
<h1>Our team</h1>
${[1, 2, 3, 4].map((n) => `<div class="card"><button class="read-bio" data-bio="${n}">Read full bio</button></div>`).join('\n')}
<div class="card"><a class="read-bio" href="/other.html">Read full bio</a></div>
<div class="card"><button class="read-bio" data-go="1">Read full bio</button></div>
<button class="faq">Question</button><div class="faq-panel" hidden>The answer, shown on a click.</div>
<script>
  let modal = null;
  document.addEventListener('click', async (e) => {
    const faq = e.target.closest('.faq');
    if (faq) faq.nextElementSibling.hidden = !faq.nextElementSibling.hidden;
    const b = e.target.closest('button.read-bio');
    if (!b) return;
    // A button that sends the page elsewhere: the scripts must stop it.
    if (b.dataset.go) { location.href = '/other.html'; return; }
    const text = await (await fetch('/bio-' + b.dataset.bio + '.txt')).text();
    modal = document.createElement('div');
    modal.className = 'bio-modal';
    modal.textContent = text;
    document.body.append(modal);
    modal.getBoundingClientRect();
    modal.classList.add('open');
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !modal) return;
    const m = modal;
    modal = null;
    m.classList.remove('open');
    m.addEventListener('transitionend', () => m.remove(), { once: true });
  });
</script>`;

const site = mkdtempSync(join(tmpdir(), 'measure-click-'));
writeFileSync(join(site, 'team.html'), team);
writeFileSync(join(site, 'other.html'), '<!doctype html><p>Another page entirely</p>');
for (const n of [1, 2, 3, 4]) writeFileSync(join(site, `bio-${n}.txt`), BIO(n));

let server: Server;
let BASE = '';
test.beforeAll(async () => {
  server = createServer((req, res) => {
    const file = join(site, (req.url ?? '/').split('?')[0]);
    if (!file.startsWith(site) || !existsSync(file)) {
      res.writeHead(404).end();
      return;
    }
    // A short delay, as a real fetch has.
    setTimeout(() => res.writeHead(200, { 'content-type': extname(file) === '.html' ? 'text/html' : 'text/plain' }).end(readFileSync(file)), 150);
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  BASE = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

const tags: string[] = [];
const run = (script: string, args: string[]) =>
  new Promise<{ status: number | null; stdout: string; stderr: string; tag: string }>((done) => {
    const tag = `test-159-${Math.random().toString(36).slice(2, 8)}`;
    tags.push(tag);
    // Async, so this process's server can answer the script's requests.
    const child = spawn('node', [`scripts/measure-live/${script}`, ...args], { env: { ...process.env, BASE, TAG: tag, WIDTHS: '1440' } });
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

test.afterAll(async () => {
  for (const tag of tags) {
    rmSync(`${OUT}/${tag}`, { recursive: true, force: true });
    rmSync(`${OUT}/shots/${tag}`, { recursive: true, force: true });
    rmSync(`${OUT}/text/${tag}`, { recursive: true, force: true });
  }
  await new Promise((done) => server.close(done));
  rmSync(site, { recursive: true, force: true });
});

test.describe.configure({ timeout: 180_000 });

test('both scripts know --click and want a selector with it', async () => {
  for (const script of ['motion.mjs', 'text.mjs']) {
    const r = await run(script, ['--click', '/team.html']);
    expect(r.status, script).toBe(1);
    expect(r.stderr, script).toContain('--click needs a CSS selector');
  }
});

test('motion.mjs --click: what opens and closes, with timings, and links to other pages skipped', async () => {
  const r = await run('motion.mjs', ['--select=h1', '--click=.read-bio, .faq', '/team.html']);
  expect(r.status, r.stderr).toBe(0);
  const text = readFileSync(`${OUT}/${r.tag}/team.html_1440_motion.txt`, 'utf8');
  const click = text.slice(text.indexOf('## Click: .read-bio, .faq'));
  expect(click.length, text).toBeGreaterThan(30);

  // The fetched bio appears, with its box, its first 200 characters and its transition.
  expect(click).toContain('wait 400ms after click');
  expect(click).toContain('ran: <div bio-modal.open>: transition opacity 300ms ease delay 100ms');
  expect(click).toContain('appeared: <div bio-modal.open> box left 400 top 40 width 400 height 300');
  expect(click).toContain(`text: ${JSON.stringify(`${BIO(1).trim().slice(0, 200)}…`)}`);
  expect(click).toContain('transition: opacity 0.3s ease delay 0.1s');
  // Escape closes it, with the closing timing.
  expect(click).toContain('closed by Escape: wait 200ms after close');
  expect(click).toContain('disappeared: <div bio-modal> box removed from the page');
  // A panel Escape leaves open closes on a second click.
  expect(click).toMatch(/<button faq> "Question":\n {2}wait 0ms after click\n {2}appeared: <div faq-panel> box left \d+ top \d+ width 300 height 60\n {4}text: "The answer, shown on a click."/);
  expect(click).toContain('closed by clicking again');

  // Never followed: the link is skipped and named, and a script sending the page away is stopped.
  expect(click).toContain('<a read-bio> "Read full bio": skipped, a link to another page (/other.html)');
  expect(click).not.toContain('Another page');
  expect(click).not.toContain('went back');
  expect(click).toMatch(/stopped a navigation to http:\/\/127\.0\.0\.1:\d+\/other\.html/);
  expect(click).toContain('disappeared: <div faq-panel> box hidden (no box)');
  expect(click).toContain('(6 clicked)');
  // No --shots, no screenshots.
  expect(existsSync(`${OUT}/shots/${r.tag}`)).toBe(false);
});

test('motion.mjs --click --shots: the opened area at rest and open, for the first 3 clicks', async () => {
  const r = await run('motion.mjs', ['--select=h1', '--click=button.read-bio', '--shots', '/team.html']);
  expect(r.status, r.stderr).toBe(0);
  const dir = `${OUT}/shots/${r.tag}`;
  for (const k of [1, 2, 3]) {
    for (const state of [0, 1]) {
      const file = `${dir}/team.html-click-${k}_1440_${state}.png`;
      expect(existsSync(file), file).toBe(true);
      expect(readFileSync(file).subarray(1, 4).toString()).toBe('PNG');
    }
    // At rest the area is empty; open, it shows the bio.
    expect(readFileSync(`${dir}/team.html-click-${k}_1440_0.png`).equals(readFileSync(`${dir}/team.html-click-${k}_1440_1.png`)), `click ${k}`).toBe(false);
  }
  expect(existsSync(`${dir}/team.html-click-4_1440_0.png`)).toBe(false);
});

test('text.mjs --click: text that appears only after a click is included, and links are never followed', async () => {
  const r = await run('text.mjs', ['--click=.read-bio', '/team.html']);
  expect(r.status, r.stderr).toBe(0);
  const text = readFileSync(`${OUT}/text/${r.tag}/team.html.txt`, 'utf8');
  // Not in the page before the clicks.
  const before = text.slice(0, text.indexOf('## Clicks: .read-bio'));
  expect(before).toContain('H1: Our team');
  expect(before).not.toContain('Founder 1 bio');
  // Each bio, after its own click.
  for (const n of [1, 2, 3, 4]) {
    expect(text).toContain(`## After clicking ${n}: <button read-bio> "Read full bio"\nDIV: ${BIO(n).trim()}`);
  }
  expect(text).toContain('<a read-bio> "Read full bio": skipped, a link to another page (/other.html)');
  expect(text).toContain(`## After clicking 5: <button read-bio> "Read full bio"\n(nothing new)\n(stopped a navigation to ${BASE}/other.html)`);
  expect(text).not.toContain('Another page');
  expect(text).toContain('(5 clicked)');
});
