// #658 (ADR-0014 decision 3): a Harness Developer pull request that waits for
// the Project Manager (it touches a guardrail, PM_ONLY_PATHS) starts its body
// with `## For the Project Manager`, two or three plain sentences. A workflow
// step tells the Reviewer whether it is needed and what it found; the Reviewer
// judges it is plain. The run rules ask for it.

import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { PM_SECTION, guardrailFiles, pmSectionProblem, pmSummarySection } from '../.github/agents/pm-summary';

const f = (filename: string, status = 'modified', previous_filename?: string) => ({ filename, status, ...(previous_filename ? { previous_filename } : {}) });
const GOOD = `${PM_SECTION}\n\nThis changes which pull requests wait for you. If it is wrong, an agent could change its own rules without you seeing.\n\nTicket: #700\n\n## Follow-ups\n\nNone\n\n## Handoff\n\n**Landed:** this.`;

test('the heading is exactly as the ADR names it', () => {
  expect(PM_SECTION).toBe('## For the Project Manager');
});

test('guardrails are the Project Manager list, found by file and by a rename', () => {
  expect(guardrailFiles([f('.github/ISSUE_TEMPLATE/x.md'), f('docs/agents/handoff.md'), f('tests/site-agents-x.spec.ts')])).toEqual([]);
  expect(guardrailFiles([f('.github/workflows/x.yml'), f('docs/agents/handoff.md'), f('AGENTS.md')])).toEqual(['.github/workflows/x.yml', 'AGENTS.md']);
  expect(guardrailFiles([f('docs/agents/y.md', 'renamed', 'site-agents/x.md')])).toEqual(['docs/agents/y.md']);
  // #1160 (ADR-0019 decision 5): code that runs with secrets and the dependency files.
  const secretCode = ['.github/agents/engine.ts', '.github/actions/api-budget/budget.mjs', 'scripts/x.mjs', 'package.json', 'package-lock.json', '.node-version'];
  expect(guardrailFiles(secretCode.map((p) => f(p)))).toEqual(secretCode);
});

test('the section must come first, under its heading, with text in it', () => {
  expect(pmSectionProblem(GOOD)).toBeNull();
  expect(pmSectionProblem(`\n\n${GOOD}`)).toBeNull();
  expect(pmSectionProblem('Ticket: #700\n\n## Handoff\n\nx')).toMatch(/no `## For the Project Manager` section/);
  expect(pmSectionProblem(`Ticket: #700\n\n${GOOD}`)).toMatch(/not at the top/);
  expect(pmSectionProblem(`${PM_SECTION}\n\n## Follow-ups\n\nNone`)).toMatch(/empty/);
  expect(pmSectionProblem(null)).toMatch(/no `## For the Project Manager` section/);
});

test('the Reviewer section: only a Harness Developer pull request touching a guardrail needs it', () => {
  expect(pmSummarySection('developer', [f('.github/workflows/x.yml')], 'Ticket: #700')).toBeNull();
  expect(pmSummarySection('harness-developer', [f('docs/agents/handoff.md')], 'Ticket: #700')).toBeNull();
  expect(pmSummarySection('harness-developer', [f('scripts/x.mjs')], 'Ticket: #700')).toMatch(/no `## For the Project Manager` section/);
  const ok = pmSummarySection('harness-developer', [f('.github/workflows/x.yml')], GOOD)!;
  expect(ok).toContain('### For the Project Manager (#658, ADR-0014)');
  expect(ok).toContain('`.github/workflows/x.yml`');
  expect(ok).toContain('is at the top');
  const missing = pmSummarySection('harness-developer', [f('AGENTS.md')], 'Ticket: #700\n\n## Handoff\n\nx')!;
  expect(missing).toContain('`blocking`');
  expect(missing).toMatch(/no `## For the Project Manager` section/);
});

test('the Reviewer gets the section and the rules to judge it', () => {
  const ctx = readFileSync('.github/agents/review-context.ts', 'utf8');
  expect(ctx).toContain('pmSummarySection(');
  const rules = readFileSync('.github/agents/run-reviewer.md', 'utf8');
  expect(rules).toContain('## For the Project Manager');
  expect(rules).toContain('ADR-0014');
});

test('the Harness Developer is asked for the section, and no longer told every pull request waits', () => {
  const rules = readFileSync('.github/agents/run-harness-developer.md', 'utf8');
  expect(rules).toContain('## For the Project Manager');
  expect(rules).not.toContain('Every pull request you open waits for the Project Manager');
  const role = readFileSync('site-agents/harness-developer/role.md', 'utf8');
  expect(role).not.toContain('whatever it changes');
});
