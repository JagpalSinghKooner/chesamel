import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { isAgentWorkflow, sections, type StatusInput } from '../.github/agents/status-rules';

// The status issue's Production section (#175, Q115 on #77): red while a
// production-red issue is open, else green, with the last good deploy.

const BASE: StatusInput = { now: '2026-12-02T16:00:00Z', waiting: [], inFlight: [], ready: [], merged: [], failedRuns: [], consolidation: null };

test('status: production green shows the last good deploy with an absolute time', () => {
  const text = sections({ ...BASE, production: { redIssue: null, lastGood: { sha: 'd285dca9e72c', at: '2026-12-02T15:57:00Z' } } });
  expect(text.endsWith('## Production\n\n**Green.**\nLast good deploy: commit d285dca, checked 2 Dec, 15:57 UTC.')).toBe(true);
});

test('status: production red names the issue, and with no good run yet says so', () => {
  const text = sections({ ...BASE, production: { redIssue: 301, lastGood: null } });
  expect(text).toContain('**Red:** #301');
  expect(text).toContain('Last good deploy: none yet.');
});

test('status: left out, there is no Production section, so older inputs are unchanged', () => {
  expect(sections(BASE)).not.toContain('## Production');
});

test('status: status.ts reads production state, and status.yml wakes on the check and the label', () => {
  // #458: status.ts reads it through status-reads.ts.
  expect(readFileSync('.github/agents/status.ts', 'utf8')).toContain("from './status-reads.ts'");
  const src = readFileSync('.github/agents/status-reads.ts', 'utf8');
  // #218: the same hold rule as the dispatcher and the Policy check.
  expect(src).toContain("import { readHold, type Hold } from '../policy/hold.ts'");
  expect(src).toContain('/actions/workflows/${CHECK_WORKFLOW}/runs?branch=main&event=push&status=success');
  const yml = readFileSync('.github/workflows/status.yml', 'utf8');
  expect(yml).toMatch(/workflows: \[[^\]]*Production check\]/);
  expect(yml).toContain('"production-red"]');
  expect(isAgentWorkflow('.github/workflows/production-check.yml')).toBe(true);
  expect(isAgentWorkflow('.github/workflows/production-hold.yml')).toBe(true);
});
