import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

// #892 (cleanup from #889's review, #789): AGENTS.md's Coordinator watch bullet
// described the stall restart only as "(`ready-for-agent` off and on)", leaving
// out `in-progress` coming off, which `watch-apply.ts`'s stalls() does first
// (removeLabel IN_PROGRESS, then READY off and on) and `docs/agents/handoff.md`
// says. A local window copied the short wording by hand and its restart did nothing.

const watchLine = () => {
  const line = readFileSync('AGENTS.md', 'utf8')
    .split('\n')
    .find((l) => l.startsWith("- **The Coordinator's `watch`**"));
  expect(line, "AGENTS.md has its Coordinator's `watch` bullet").toBeTruthy();
  return line!;
};

test('AGENTS.md says the watch restart takes `in-progress` off as well (#892)', () => {
  expect(watchLine()).toContain('once (`in-progress` off, `ready-for-agent` off and on)');
});

test('the code AGENTS.md describes still takes `in-progress` off, then `ready-for-agent` off and on (#892)', () => {
  const src = readFileSync('.github/agents/watch-apply.ts', 'utf8');
  const restart = src.slice(src.indexOf('await comment(i.number, restartComment(v.what));'));
  const off = restart.indexOf('removeLabel(i.number, IN_PROGRESS)');
  const readyOff = restart.indexOf('removeLabel(i.number, READY)');
  const readyOn = restart.indexOf('labels: [READY]');
  expect(off).toBeGreaterThan(-1);
  expect(readyOff).toBeGreaterThan(off);
  expect(readyOn).toBeGreaterThan(readyOff);
});
