import { test, expect } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// #626: motion.mjs --text=<css> samples an element's visible text every 50ms
// from before it scrolls into view until it stops changing, with each change's
// time from the moment it came into view. Run against small local fixtures
// (BASE=file://…), never the network.

const OUT = 'scripts/measure-live/out';
const site = mkdtempSync(join(tmpdir(), 'measure-text-626-'));

// Types "Connect" one letter every 200ms once the line comes into view, starting from "/".
writeFileSync(
  join(site, 'typed.html'),
  `<!doctype html><style>body { margin: 0; } .spacer { height: 3000px; }</style>
<h1>Typed</h1><div class="spacer"></div><p class="cta">/</p>
<script>
  const p = document.querySelector('.cta');
  new IntersectionObserver((entries, o) => {
    if (!entries[0].isIntersecting) return;
    o.disconnect();
    const word = 'Connect';
    let i = 0;
    const t = setInterval(() => { p.textContent = word.slice(0, ++i); if (i === word.length) clearInterval(t); }, 200);
  }).observe(p);
</script>`,
);

// Types "Hi", erases it, then types it again: the text goes back to an earlier value.
writeFileSync(
  join(site, 'loop.html'),
  `<!doctype html><style>body { margin: 0; } .spacer { height: 3000px; }</style>
<h1>Loop</h1><div class="spacer"></div><p class="cta">/</p>
<script>
  const p = document.querySelector('.cta');
  new IntersectionObserver((entries, o) => {
    if (!entries[0].isIntersecting) return;
    o.disconnect();
    const steps = ['H', 'Hi', 'H', '/', 'H', 'Hi'];
    let i = 0;
    const t = setInterval(() => { p.textContent = steps[i++]; if (i === steps.length) clearInterval(t); }, 200);
  }).observe(p);
</script>`,
);

// The text never changes: a cover in ::after slides off it, as on live's /careers/.
writeFileSync(
  join(site, 'cover.html'),
  `<!doctype html><style>
  body { margin: 0; } .spacer { height: 3000px; }
  .cta { position: relative; display: inline-block; }
  .cta::before { content: "/"; }
  .cta::after { content: ""; position: absolute; top: 0; left: 0; width: 100px; height: 100%; background: rgb(20, 31, 38); transition: left 600ms ease-out, width 600ms ease-out; }
  .cta.shown::after { left: 100px; width: 0; }
</style>
<h1>Cover</h1><div class="spacer"></div><p class="cta">Connect with us.</p>
<script>
  const p = document.querySelector('.cta');
  new IntersectionObserver((entries) => { if (entries[0].isIntersecting) p.classList.add('shown'); }).observe(p);
</script>`,
);

const BASE = pathToFileURL(site).href;
const tags: string[] = [];
const run = (args: string[]) =>
  new Promise<{ status: number | null; stdout: string; stderr: string; tag: string }>((done) => {
    const tag = `test-626-${Math.random().toString(36).slice(2, 8)}`;
    tags.push(tag);
    const child = spawn(process.execPath, ['scripts/measure-live/motion.mjs', ...args], { env: { ...process.env, BASE, TAG: tag, WIDTHS: '1440' } });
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
const section = (tag: string, page: string) => {
  const text = readFileSync(`${OUT}/${tag}/${page}_1440_motion.txt`, 'utf8');
  return text.slice(text.indexOf('## Text over time'), text.indexOf('## Transitions and animations'));
};

test.afterAll(() => {
  for (const tag of tags) rmSync(`${OUT}/${tag}`, { recursive: true, force: true });
  rmSync(site, { recursive: true, force: true });
});

test.describe.configure({ timeout: 180_000 });

test('--text needs a CSS selector', async () => {
  const r = await run(['--text', '/typed.html']);
  expect(r.status).toBe(1);
  expect(r.stderr).toContain('--text needs a CSS selector');
});

test('--text samples every 50ms from coming into view until the text stops changing', async () => {
  const r = await run(['--select=h1', '--text=.cta', '/typed.html']);
  expect(r.status, r.stderr).toBe(0);
  const s = section(r.tag, 'typed.html');
  expect(s).toContain('## Text over time: .cta (every 50ms)');
  expect(s).toContain('element: <p cta>');
  expect(s).toMatch(/came into view at \d+ms after the first sample/);
  // Before it came into view: only "/", at a negative time.
  expect(s).toMatch(/\n-\d+ms "\/"/);
  // Each letter in turn, at a time from coming into view.
  const order = ['C', 'Co', 'Con', 'Conn', 'Conne', 'Connec', 'Connect'].map((t) => s.search(new RegExp(`\\n\\d+ms ${JSON.stringify(t)}( |\\n)`)));
  for (const i of order) expect(i, s).toBeGreaterThan(0);
  expect([...order].sort((a, b) => a - b)).toEqual(order);
  expect(s).toMatch(/ended at \d+ms: no change for 5000ms \(\d+ samples\)/);
  // Seven letters, 200ms apart: six gaps, each about 200ms (sampled every 50ms).
  const gaps = s.match(/text changed 6 times after the first change in view; gap between changes min (\d+)ms, median (\d+)ms, max (\d+)ms/);
  expect(gaps, s).not.toBeNull();
  for (const g of gaps!.slice(1).map(Number)) {
    expect(g).toBeGreaterThanOrEqual(100);
    expect(g).toBeLessThanOrEqual(300);
  }
  expect(s).toContain('never went back to an earlier text');
  // It is in the console output too.
  expect(r.stdout).toContain('## Text over time: .cta (every 50ms)');
});

test('--text says when the text goes back to an earlier value (it repeats or erases)', async () => {
  const r = await run(['--select=h1', '--text=.cta', '/loop.html']);
  expect(r.status, r.stderr).toBe(0);
  expect(section(r.tag, 'loop.html')).toMatch(/went back to an earlier text at \d+ms: "H" \(it repeats or erases\)/);
});

test('--text follows a cover in ::after sliding off text that never changes', async () => {
  const r = await run(['--select=h1', '--text=.cta', '/cover.html']);
  expect(r.status, r.stderr).toBe(0);
  const s = section(r.tag, 'cover.html');
  expect(s).toContain('text changed 0 times in all');
  expect(s).toMatch(/-\d+ms "Connect with us\." \[::before "\/" opacity 1 [^\n]*::after "" opacity 1 left 0px width 100px background rgb\(20, 31, 38\)/);
  expect(s).toMatch(/\n\d+ms "Connect with us\." \[[^\n]*::after "" opacity 1 left 100px width 0px [^\n]*class "cta shown"/);
  expect(s).toContain('animations on it or inside it: itself::after: left 600ms ease-out delay 0ms x1; itself::after: width 600ms ease-out delay 0ms x1');
});

test('--text with a selector nothing matches says so and still measures the page', async () => {
  const r = await run(['--select=h1', '--text=.missing', '/typed.html']);
  expect(r.status, r.stderr).toBe(0);
  expect(section(r.tag, 'typed.html')).toContain('nothing matches it');
});
