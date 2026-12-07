import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { motionFrom, onlyFrom } from '../scripts/measure-live/args.mjs';

// #771: shots.mjs takes --motion and --only= as flags, like its --widths=
// (#405), since a Site Agent can't put MOTION=1 or ONLY=0,1 in front of a
// command. Each flag wins over its prefix, and the prefixes still work by
// hand. It runs against a small local fixture (BASE=file://…), never the network.

const OUT = 'scripts/measure-live/out/shots';
const site = mkdtempSync(join(tmpdir(), 'shots-motion-only-'));
// 4500px tall: three 2000px segments (0, 1 and 2).
writeFileSync(join(site, 'page.html'), '<!doctype html><body style="margin:0;height:4500px">A page</body>');
// 1500px tall with motion reduced, 3000px with motion on; shots.mjs prints each
// page's height, so the height shows which one it loaded.
writeFileSync(
  join(site, 'motion.html'),
  '<!doctype html><style>body{margin:0;height:3000px}@media (prefers-reduced-motion: reduce){body{height:1500px}}</style><body>A page</body>',
);
const BASE = pathToFileURL(site).href;

const tags: string[] = [];
const run = (args: string[], env: Record<string, string> = {}) => {
  const tag = `test-771-${Math.random().toString(36).slice(2, 8)}`;
  tags.push(tag);
  const r = spawnSync(process.execPath, ['scripts/measure-live/shots.mjs', ...args], {
    encoding: 'utf8',
    env: { ...process.env, BASE, TAG: tag, WIDTHS: '', ONLY: '', MOTION: '', ...env },
    timeout: 90_000,
  });
  // Playwright sets FORCE_COLOR, which colours the height console.log prints.
  return { ...r, stdout: r.stdout.replace(/\x1b\[[0-9;]*m/g, ''), tag };
};

test.afterAll(() => {
  for (const tag of tags) rmSync(`${OUT}/${tag}`, { recursive: true, force: true });
  rmSync(site, { recursive: true, force: true });
});

test('motionFrom: --motion or a non-empty MOTION keeps motion on; neither reduces it', () => {
  expect(motionFrom({ motion: true }, {})).toBe(true);
  expect(motionFrom({}, { MOTION: '1' })).toBe(true);
  expect(motionFrom({}, {})).toBe(false);
  expect(motionFrom({}, { MOTION: '' })).toBe(false);
  expect(() => motionFrom({ motion: '1' }, {})).toThrow('Bad motion');
});

test('onlyFrom: the flag wins over ONLY, and with neither every segment is kept', () => {
  expect(onlyFrom({ only: '0,2' }, { ONLY: '1' })).toEqual([0, 2]);
  expect(onlyFrom({}, { ONLY: '1' })).toEqual([1]);
  expect(onlyFrom({}, {})).toBeNull();
  expect(onlyFrom({}, { ONLY: '' })).toBeNull();
});

for (const only of ['abc', '-1', '1.5', '0,', '']) {
  test(`shots.mjs refuses --only=${only} before any screenshot`, () => {
    const r = run([`--only=${only}`, '/page.html']);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('Bad segments');
    expect(existsSync(`${OUT}/${r.tag}`)).toBe(false);
  });
}

test('shots.mjs refuses --only with no value, --motion with a value and a typo', () => {
  const bare = run(['--only', '/page.html']);
  expect(bare.status).toBe(1);
  expect(bare.stderr).toContain('Bad segments');
  const valued = run(['--motion=1', '/page.html']);
  expect(valued.status).toBe(1);
  expect(valued.stderr).toContain('Bad motion');
  const typo = run(['--motions', '/page.html']);
  expect(typo.status).toBe(1);
  expect(typo.stderr).toContain('Unknown option --motions');
});

test('shots.mjs --only=0,2 saves only those segments, even with ONLY set', () => {
  const r = run(['--widths=390', '--only=0,2', '/page.html'], { ONLY: '1' });
  expect(r.status, r.stderr).toBe(0);
  expect(readdirSync(`${OUT}/${r.tag}`).sort()).toEqual(['page.html_390_0.png', 'page.html_390_2.png']);
});

test('shots.mjs still reads ONLY by hand, and with neither saves every segment', () => {
  const env = run(['--widths=390', '/page.html'], { ONLY: '1' });
  expect(env.status, env.stderr).toBe(0);
  expect(readdirSync(`${OUT}/${env.tag}`)).toEqual(['page.html_390_1.png']);
  const all = run(['--widths=390', '/page.html']);
  expect(all.status, all.stderr).toBe(0);
  expect(readdirSync(`${OUT}/${all.tag}`).sort()).toEqual(['page.html_390_0.png', 'page.html_390_1.png', 'page.html_390_2.png']);
});

test('shots.mjs keeps motion on with --motion or MOTION, and reduces it with neither', () => {
  const flag = run(['--widths=390', '--motion', '/motion.html']);
  expect(flag.status, flag.stderr).toBe(0);
  expect(flag.stdout).toContain('motion.html_390 3000');
  const env = run(['--widths=390', '/motion.html'], { MOTION: '1' });
  expect(env.status, env.stderr).toBe(0);
  expect(env.stdout).toContain('motion.html_390 3000');
  const neither = run(['--widths=390', '/motion.html']);
  expect(neither.status, neither.stderr).toBe(0);
  expect(neither.stdout).toContain('motion.html_390 1500');
});
