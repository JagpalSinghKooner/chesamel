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
    expect(text, f).toContain('The screenshot server (`npm run serve -- 4321`) is the one exception');
  }
});
