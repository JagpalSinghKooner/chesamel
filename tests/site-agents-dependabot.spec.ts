import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';

// #1173 (ADR-0019 decision 4): Dependabot proposes npm and GitHub Actions
// updates. Its pull requests wait for the Project Manager (the Policy check
// holds dependency files and workflows), and its schedule is never a cron.

const text = readFileSync('.github/dependabot.yml', 'utf8');
const config = parse(text) as { version: number; updates: { 'package-ecosystem': string; directory: string; schedule: { interval: string } }[] };

test('Dependabot watches npm and GitHub Actions from the root (#1173)', () => {
  expect(config.version).toBe(2);
  expect(config.updates.map((u) => `${u['package-ecosystem']} ${u.directory}`).sort()).toEqual(['github-actions /', 'npm /']);
});

test('Dependabot runs weekly, never on a cron (#294, #1173)', () => {
  for (const u of config.updates) expect(u.schedule.interval).toBe('weekly');
  expect(JSON.stringify(config)).not.toMatch(/cron/);
});
