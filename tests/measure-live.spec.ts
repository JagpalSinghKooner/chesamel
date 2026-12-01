import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// The measuring scripts (#149): motion.mjs reads what changes inside a hovered
// element, pairs each duration with its delay, hovers only --select's elements
// and saves --shots; all four refuse a page not starting with /. They run
// against a small local fixture (BASE=file://…), never the network.

const OUT = 'scripts/measure-live/out';
const STYLE = `
  body { margin: 0; padding: 40px; font: 16px sans-serif; }
  .other { color: rgb(0, 0, 0); }
  .other:hover { color: rgb(0, 0, 255); }
  .card { display: block; position: relative; width: 200px; height: 100px; margin: 10px; background: #fff; }
  .card svg { position: absolute; left: 20px; top: 10px; width: 50px; height: 40px; opacity: 0; transition: opacity 500ms ease-in 200ms, transform 100ms; }
  .card:hover svg { opacity: 1; }
  .card .dots { position: absolute; left: 100px; top: 0; width: 20px; height: 20px; }
  .card:hover .dots { background-image: url("dots.png"); }
  .slow { color: rgb(0, 0, 0); transition: color 5s linear 1s; }
  .slow:hover { color: rgb(255, 0, 0); }
`;
const card = (n: number) =>
  `<div class="card" id="card${n}"><svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" fill="#3a2e8e"/></svg><span class="dots"></span></div>`;
const site = mkdtempSync(join(tmpdir(), 'measure-live-'));
writeFileSync(join(site, 'cards.html'), `<!doctype html><style>${STYLE}</style><a class="other" href="#">Other</a>${[1, 2, 3, 4].map(card).join('')}`);
writeFileSync(join(site, 'slow.html'), `<!doctype html><style>${STYLE}</style><a class="slow" href="#">Slow</a>`);
const BASE = pathToFileURL(site).href;

const tags: string[] = [];
const run = (script: string, args: string[]) => {
  const tag = `test-149-${Math.random().toString(36).slice(2, 8)}`;
  tags.push(tag);
  const r = spawnSync('node', [`scripts/measure-live/${script}`, ...args], {
    encoding: 'utf8',
    env: { ...process.env, BASE, TAG: tag, WIDTHS: '1440' },
    timeout: 90_000,
  });
  return { ...r, tag };
};
const motion = (tag: string, page: string) => readFileSync(`${OUT}/${tag}/${page}_1440_motion.txt`, 'utf8');

test.afterAll(() => {
  for (const tag of tags) {
    rmSync(`${OUT}/${tag}`, { recursive: true, force: true });
    rmSync(`${OUT}/shots/${tag}`, { recursive: true, force: true });
  }
  rmSync(site, { recursive: true, force: true });
});

test('all four scripts refuse a page argument not starting with /', () => {
  for (const script of ['measure.mjs', 'colours.mjs', 'shots.mjs', 'motion.mjs']) {
    const r = run(script, ['careers/']);
    expect(r.status, script).toBe(1);
    expect(r.stderr, script).toContain('must start with /');
  }
  // In motion.mjs an argument starting with -- is an option, not a page.
  const r = run('motion.mjs', ['--bogus']);
  expect(r.status).toBe(1);
  expect(r.stderr).toContain('Unknown option --bogus');
});

test('motion.mjs: with no options it hovers links and buttons, not the cards', () => {
  const r = run('motion.mjs', ['/cards.html']);
  expect(r.status, r.stderr).toBe(0);
  const text = motion(r.tag, 'cards.html');
  expect(text).toContain('<a other> "Other": color rgb(0, 0, 0) -> rgb(0, 0, 255)');
  expect(text).toContain('(1 hovered)');
  expect(text).not.toContain('inside <svg');
});

test('motion.mjs --select: hovers only matching elements and prints what changes inside them', () => {
  const r = run('motion.mjs', ['--select=.card', '/cards.html']);
  expect(r.status, r.stderr).toBe(0);
  const text = motion(r.tag, 'cards.html');
  expect(text).toContain('## Hover (after the transition has run): .card');
  expect(text).not.toContain('"Other"');
  expect(text).toContain('(4 hovered)');
  // The hidden SVG fading in, with its transitions, markup and box.
  // Every card, the first included, is read at rest before it is hovered.
  expect(text.match(/inside <svg >: opacity 0 -> 1/g)).toHaveLength(4);
  expect(text).toContain('transition at rest: opacity, transform 0.5s, 0.1s ease-in, ease delay 0.2s, 0s');
  expect(text).toContain('svg: <svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" fill="#3a2e8e"></circle></svg>');
  expect(text).toContain('box (relative to the hovered element): left 20 top 10 width 50 height 40');
  // A background image appearing, with its address.
  expect(text).toMatch(/inside <span dots>: backgroundImage none -> url\(".*dots\.png"\)/);
  expect(text).toMatch(/background image: file:\/\/.*\/dots\.png/);
  // 500ms + its own 200ms delay beats 100ms + 0ms.
  expect(text).toContain('wait 700ms after hover, 700ms after leave');
  // No --shots, no screenshots.
  expect(existsSync(`${OUT}/shots/${r.tag}`)).toBe(false);
});

test('motion.mjs: the wait after a hover and a leave is capped at 3000ms', () => {
  const r = run('motion.mjs', ['/slow.html']);
  expect(r.status, r.stderr).toBe(0);
  expect(motion(r.tag, 'slow.html')).toContain('wait 3000ms after hover, 3000ms after leave');
});

test('motion.mjs --shots: rest and hovered screenshots for the first 3 elements that change', () => {
  const r = run('motion.mjs', ['--select=.card', '--shots', '/cards.html']);
  expect(r.status, r.stderr).toBe(0);
  const dir = `${OUT}/shots/${r.tag}`;
  for (const k of [1, 2, 3]) {
    for (const state of [0, 1]) {
      const file = `${dir}/cards.html-hover-${k}_1440_${state}.png`;
      expect(existsSync(file), file).toBe(true);
      expect(readFileSync(file).subarray(1, 4).toString()).toBe('PNG');
    }
  }
  expect(existsSync(`${dir}/cards.html-hover-4_1440_0.png`)).toBe(false);
  // Rest and hovered differ: the dot pattern shows only on hover.
  for (const k of [1, 2, 3]) {
    expect(readFileSync(`${dir}/cards.html-hover-${k}_1440_0.png`).equals(readFileSync(`${dir}/cards.html-hover-${k}_1440_1.png`)), `card ${k}`).toBe(false);
  }
});
