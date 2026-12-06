import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

// #191: a headless Role run ends with its turn. #90's run started its tests in
// the background and ended its turn to wait, so nothing was pushed.
test('the Roles that build and test know the run ends with their turn', () => {
  for (const f of ['run-developer.md', 'run-content-writer.md', 'run-seo-specialist.md']) {
    const text = readFileSync(`.github/agents/${f}`, 'utf8');
    expect(text, f).toContain('**The run ends with your turn (#191).**');
    expect(text, f).toContain('Never end a turn to wait for something.');
    expect(text, f).toContain('Run only the Playwright tests the change touches, never the whole suite');
    expect(text, f).toContain('`sleep 60`, then read its output, and repeat until it has finished.');
    expect(text, f).toContain('The screenshot server (`npm run serve -- 4322`) is the one exception');
  }
});

// #417: the screenshot server, left running after `--ours`, held 4321, so
// Playwright's own server couldn't start, and `PORT=4322` in front of the
// command is refused. It now serves on `--ours`'s port, 4322; Playwright keeps 4321.
test('the screenshot server serves on --ours\'s port, never Playwright\'s', async () => {
  const { OURS } = await import('../scripts/measure-live/args.mjs');
  expect(OURS).toBe('http://localhost:4322');
  const config = readFileSync('playwright.config.ts', 'utf8');
  expect(config).toContain('process.env.PORT ?? 4321');
  expect(config).toContain('reuseExistingServer: false');
  for (const f of ['run-developer.md', 'run-content-writer.md', 'run-seo-specialist.md']) {
    const text = readFileSync(`.github/agents/${f}`, 'utf8');
    expect(text, f).toContain('serve it in the background: `npm run serve -- 4322`');
    expect(text, f).not.toMatch(/npm run serve -- 4321|npm run serve`(?! --)/);
    expect(text, f).toContain('so it never holds 4321, the port Playwright starts its own server on (#417)');
  }
  const handoff = readFileSync('docs/agents/handoff.md', 'utf8');
  expect(handoff).toContain('`--ours` (our local build served with `npm run serve -- 4322` at `http://localhost:4322`, tag `ours`;');
  expect(handoff).not.toContain('http://localhost:4321');
});
