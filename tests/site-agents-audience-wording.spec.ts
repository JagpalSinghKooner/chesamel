import { test, expect } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';

// #268: the Designer's run rules use the same Requester wording as the PR
// Roles' (#249), and no run rule still says a ticket's `## Parent` "names a
// `Requester:`".

const dir = '.github/agents';
const runRules = readdirSync(dir).filter((f) => /^run-.*\.md$/.test(f));

test('no run rule still tests for a Requester by its ## Parent line', () => {
  expect(runRules.length).toBeGreaterThan(0);
  for (const f of runRules) expect(readFileSync(`${dir}/${f}`, 'utf8'), f).not.toContain('names a `Requester');
});

test('the Designer and the PR Roles share one Requester wording', () => {
  const wording = 'only on a ticket whose parent issue is a Change Request (labelled `change-request`, #249).';
  for (const f of ['run-designer.md', 'run-developer.md', 'run-content-writer.md', 'run-seo-specialist.md']) {
    expect(readFileSync(`${dir}/${f}`, 'utf8'), f).toContain(wording);
  }
});
