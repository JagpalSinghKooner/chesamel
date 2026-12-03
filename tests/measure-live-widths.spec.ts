import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';

// #67: measure.mjs takes --widths as a flag, since a Site Agent can't put
// WIDTHS=… in front of a command. A bad list stops before any browser opens.
const run = (...args: string[]) => spawnSync(process.execPath, ['scripts/measure-live/measure.mjs', ...args], { encoding: 'utf8', env: { ...process.env, WIDTHS: '' } });

for (const widths of ['abc', '100', '1440,', '1440.5']) {
  test(`measure.mjs refuses --widths=${widths}`, () => {
    const result = run(`--widths=${widths}`, '--ours', '/');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Bad widths');
  });
}

test('measure.mjs refuses an unknown flag, as before', () => {
  const result = run('--width=390', '--ours', '/');
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('Unknown option --width');
});
