import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { widthsFrom } from '../scripts/measure-live/args.mjs';

// #405: shots.mjs takes --widths= as a flag, as measure.mjs has since #67,
// since a Site Agent can't put WIDTHS=… in front of a command. The flag wins
// over WIDTHS; with neither, the widths stay 1440 and 390. It runs against a
// small local fixture (BASE=file://…), never the network.

const OUT = 'scripts/measure-live/out/shots';
const site = mkdtempSync(join(tmpdir(), 'shots-widths-'));
writeFileSync(join(site, 'page.html'), '<!doctype html><body style="margin:0;height:300px">A page</body>');
const BASE = pathToFileURL(site).href;

const tags: string[] = [];
const run = (args: string[], WIDTHS = '') => {
  const tag = `test-405-${Math.random().toString(36).slice(2, 8)}`;
  tags.push(tag);
  const r = spawnSync(process.execPath, ['scripts/measure-live/shots.mjs', ...args], {
    encoding: 'utf8',
    env: { ...process.env, BASE, TAG: tag, WIDTHS },
    timeout: 90_000,
  });
  return { ...r, tag };
};

test.afterAll(() => {
  for (const tag of tags) rmSync(`${OUT}/${tag}`, { recursive: true, force: true });
  rmSync(site, { recursive: true, force: true });
});

test('widthsFrom: the flag wins over WIDTHS, and with neither the widths are 1440 and 390', () => {
  expect(widthsFrom({ widths: '1024,1280' }, { WIDTHS: '600' })).toEqual([1024, 1280]);
  expect(widthsFrom({}, { WIDTHS: '600' })).toEqual([600]);
  expect(widthsFrom({}, {})).toEqual([1440, 390]);
  expect(widthsFrom({}, { WIDTHS: '' })).toEqual([1440, 390]);
});

for (const widths of ['abc', '100', '1440,', '1440.5', '']) {
  test(`shots.mjs refuses --widths=${widths} before any screenshot`, () => {
    const r = run([`--widths=${widths}`, '/page.html']);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('Bad widths');
    expect(existsSync(`${OUT}/${r.tag}`)).toBe(false);
  });
}

test('shots.mjs refuses --widths with no value and an unknown flag', () => {
  const bare = run(['--widths', '/page.html']);
  expect(bare.status).toBe(1);
  expect(bare.stderr).toContain('Bad widths');
  const typo = run(['--width=390', '/page.html']);
  expect(typo.status).toBe(1);
  expect(typo.stderr).toContain('Unknown option --width');
});

test('shots.mjs --widths=1024,1280 screenshots only those widths, even with WIDTHS set', () => {
  const r = run(['--widths=1024,1280', '/page.html'], '600');
  expect(r.status, r.stderr).toBe(0);
  expect(readdirSync(`${OUT}/${r.tag}`).sort()).toEqual(['page.html_1024_0.png', 'page.html_1280_0.png']);
});

test('shots.mjs with no --widths keeps 1440 and 390', () => {
  const r = run(['/page.html']);
  expect(r.status, r.stderr).toBe(0);
  expect(readdirSync(`${OUT}/${r.tag}`).sort()).toEqual(['page.html_1440_0.png', 'page.html_390_0.png']);
});
