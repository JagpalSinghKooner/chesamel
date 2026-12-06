import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// #500: colours.mjs and motion.mjs take --widths as a flag, as measure.mjs (#67)
// and shots.mjs (#405) do, since a Site Agent can't put WIDTHS=… in front of a
// command. A bad list stops before any browser opens; a good one loads the page
// at those widths. They run against a small local fixture (BASE=file://…).

const OUT = 'scripts/measure-live/out';
const site = mkdtempSync(join(tmpdir(), 'measure-live-500-'));
writeFileSync(
  join(site, 'page.html'),
  `<!doctype html><style>a { color: rgb(0, 0, 0); transition: color 200ms; } a:hover { color: rgb(0, 0, 255); }</style><h1>Widths</h1><a href="#">Link</a>`,
);
const BASE = pathToFileURL(site).href;

const tags: string[] = [];
const run = (script: string, args: string[], env: Record<string, string> = {}) => {
  const tag = `test-500-${Math.random().toString(36).slice(2, 8)}`;
  tags.push(tag);
  const r = spawnSync(process.execPath, [`scripts/measure-live/${script}`, ...args], {
    encoding: 'utf8',
    env: { ...process.env, BASE, TAG: tag, WIDTHS: '', ...env },
    timeout: 90_000,
  });
  return { ...r, tag };
};

test.afterAll(() => {
  for (const tag of tags) {
    rmSync(`${OUT}/${tag}`, { recursive: true, force: true });
    rmSync(`${OUT}/colours/${tag}`, { recursive: true, force: true });
    rmSync(`${OUT}/shots/${tag}`, { recursive: true, force: true });
  }
  rmSync(site, { recursive: true, force: true });
});

for (const script of ['colours.mjs', 'motion.mjs']) {
  for (const widths of ['abc', '100', '1440,', '1440.5']) {
    test(`${script} refuses --widths=${widths}`, () => {
      const result = run(script, [`--widths=${widths}`, '/page.html']);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('Bad widths');
    });
  }

  test(`${script} refuses --widths with no value`, () => {
    const result = run(script, ['--widths', '/page.html']);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Bad widths');
  });

  test(`${script} refuses an unknown flag, as before`, () => {
    const result = run(script, ['--width=390', '/page.html']);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Unknown option --width');
  });
}

const coloursFile = (tag: string, width: number) => `${OUT}/colours/${tag}/page.html_${width}.txt`;
const motionFile = (tag: string, width: number) => `${OUT}/${tag}/page.html_${width}_motion.txt`;

test('colours.mjs --widths=800,1024 measures at those widths only', () => {
  const r = run('colours.mjs', ['--widths=800,1024', '/page.html']);
  expect(r.status, r.stderr).toBe(0);
  expect(readFileSync(coloursFile(r.tag, 800), 'utf8')).toContain('/page.html @ 800px');
  expect(readFileSync(coloursFile(r.tag, 1024), 'utf8')).toContain('/page.html @ 1024px');
  expect(existsSync(coloursFile(r.tag, 1440))).toBe(false);
  expect(existsSync(coloursFile(r.tag, 390))).toBe(false);
});

test('motion.mjs --widths=800 measures at that width only', () => {
  const r = run('motion.mjs', ['--widths=800', '/page.html']);
  expect(r.status, r.stderr).toBe(0);
  expect(readFileSync(motionFile(r.tag, 800), 'utf8')).toContain('/page.html @ 800px');
  expect(existsSync(motionFile(r.tag, 1440))).toBe(false);
  expect(existsSync(motionFile(r.tag, 390))).toBe(false);
});

test('the flag wins over WIDTHS, which still works by hand', () => {
  const flag = run('colours.mjs', ['--widths=800', '/page.html'], { WIDTHS: '1024' });
  expect(flag.status, flag.stderr).toBe(0);
  expect(existsSync(coloursFile(flag.tag, 800))).toBe(true);
  expect(existsSync(coloursFile(flag.tag, 1024))).toBe(false);
  const env = run('motion.mjs', ['/page.html'], { WIDTHS: '1024' });
  expect(env.status, env.stderr).toBe(0);
  expect(existsSync(motionFile(env.tag, 1024))).toBe(true);
});
