import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

// #1128 (follow-up from #1122): since #1122 the measure-live scripts read the
// saved copy of live when live's bot check blocks a runner, and a bot check is
// never a reason to stop. AGENTS.md's Loud failures paragraph still said only
// "The Designer answers with `blocked` when it can't measure live", with no
// word of the copy, so a Role reading AGENTS.md alone could stop on a bot
// check. The copy is for the parity phase only (the Project Manager, 9 Dec
// 2026), so AGENTS.md says it goes once Roles compare against production, and
// every list of what to remove then names AGENTS.md's sentence too.

const loudFailures = () => {
  const line = readFileSync('AGENTS.md', 'utf8')
    .split('\n')
    .find((l) => l.startsWith('**Loud failures**'));
  expect(line, 'AGENTS.md has its Loud failures paragraph').toBeTruthy();
  return line!;
};

test("the Required-step stops say live's bot check isn't one: the saved copy stands in (#1128)", () => {
  const line = loudFailures();
  const stops = line.slice(line.indexOf('A Role that can'), line.indexOf('Backstop:'));
  expect(stops).toContain("live's bot check is never a reason to stop");
  expect(stops).toContain('the saved copy of live');
  expect(stops).toContain('#1122');
});

test("the Designer's blocked answer names the saved copy and that it is for the parity phase only (#1128)", () => {
  const line = loudFailures();
  const designer = line.slice(line.indexOf('The Designer answers with `blocked`'), line.indexOf('The Reviewer gets'));
  expect(designer).toContain('saved copy');
  expect(designer).toContain('parity phase only');
  expect(designer).toContain('#21');
  expect(designer).toContain('#178');
  expect(designer).toContain('`docs/agents/handoff.md`');
});

test("every list of what goes with the saved copy names AGENTS.md's sentence (#1128)", () => {
  for (const file of ['docs/agents/handoff.md', 'docs/agents/local-windows.md', 'scripts/measure-live/snapshot.mjs']) {
    expect(readFileSync(file, 'utf8'), file).toMatch(/AGENTS\.md's Loud failures/);
  }
});
