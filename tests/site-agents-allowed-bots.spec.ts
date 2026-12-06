import { test, expect } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';

// #217: claude-code-action refuses a run whose actor is a bot it doesn't
// list. A bootstrap pull request pushed by chesamel-maintainer starts CI with
// that actor, so every workflow that runs the agent lists the same three bots,
// and a new Role's workflow can't miss one.

const ALLOWED = 'chesamel-bot,chesamel-maintainer,github-actions';
const files = readdirSync('.github/workflows').filter((f) => f.endsWith('.yml'));
const usesAgent = files.filter((f) =>
  /uses: anthropics\/claude-code-action@/.test(readFileSync(`.github/workflows/${f}`, 'utf8')),
);

test('allowed_bots: the eight workflows that run the agent are all found', () => {
  for (const f of [
    'review.yml',
    'consolidation.yml',
    'role-developer.yml',
    'role-coordinator.yml',
    'role-designer.yml',
    'role-content-writer.yml',
    'role-seo-specialist.yml',
    'role-harness-developer.yml',
  ]) {
    expect(usesAgent).toContain(f);
  }
});

for (const file of usesAgent) {
  test(`allowed_bots: ${file} lists ${ALLOWED} on every claude-code-action step`, () => {
    const text = readFileSync(`.github/workflows/${file}`, 'utf8');
    const steps = text.split(/\n(?= {6}- )/).filter((s) => /uses: anthropics\/claude-code-action@/.test(s));
    expect(steps.length).toBeGreaterThan(0);
    for (const step of steps) {
      expect(step.match(/^\s+allowed_bots: (.*)$/gm)?.map((l) => l.trim())).toEqual([`allowed_bots: ${ALLOWED}`]);
    }
  });
}
