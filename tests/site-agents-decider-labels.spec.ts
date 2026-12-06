import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

// AGENTS.md's "Local windows" paragraph says the Decider labels the tickets it
// settles (#460, #463), as docs/agents/local-windows.md does, and that the
// Decider never builds, loops or merges.

const paragraph = () => {
  const agents = readFileSync('AGENTS.md', 'utf8');
  const line = agents.split('\n').find((l) => l.startsWith('**Local windows**'));
  expect(line, 'AGENTS.md has a "Local windows" paragraph').toBeTruthy();
  return line as string;
};

test('AGENTS.md: the Decider labels the tickets it settles', () => {
  const p = paragraph();
  expect(p).toContain('labels the tickets it settles');
  expect(p).toContain('#460');
});

test('AGENTS.md: the Decider never builds, loops or merges', () => {
  expect(paragraph()).toContain('never builds, loops or merges');
});
