import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

// #624: every measuring script that takes --widths= (measure.mjs since #67,
// shots.mjs since #405, colours.mjs and motion.mjs since #500) is named in
// docs/agents/handoff.md's Measuring live section, so a Site Agent knows the
// flag exists and never reaches for a refused WIDTHS=… prefix.

const handoff = readFileSync('docs/agents/handoff.md', 'utf8');
const section = handoff.split('### Measuring live')[1]?.split(/\n#{1,3} /)[0] ?? '';

test('the Measuring live section names the --widths= flag', () => {
  expect(section).toContain('`--widths=`');
});

for (const script of ['measure.mjs', 'shots.mjs', 'colours.mjs', 'motion.mjs']) {
  test(`${script} reads --widths= and the docs name it beside the flag`, () => {
    const source = readFileSync(`scripts/measure-live/${script}`, 'utf8');
    expect(source).toContain("'widths'");
    expect(source).toContain('widthsFrom(');
    const flagLine = section.split('\n').find((line) => line.includes('`--widths=`')) ?? '';
    expect(flagLine).toContain(`\`${script}\``);
  });
}
