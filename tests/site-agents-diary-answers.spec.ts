import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { answersQuestion } from '../.github/agents/diary-rules';

// An answer to a Role's needs-info question is a decision, not Feedback, so it
// gets no Diary entry (decided 2 Dec 2026, #81).

test('a comment on a ticket carrying needs-info is an answer, not Feedback', () => {
  expect(answersQuestion(['role:designer', 'ready-for-agent', 'needs-info'])).toBe(true);
  expect(answersQuestion(['role:designer', 'ready-for-agent'])).toBe(false);
  // needs-human comments still count: they usually say what to fix.
  expect(answersQuestion(['role:developer', 'needs-human'])).toBe(false);
});

test('diary-run skips such a comment before writing anything, and only on an issue', () => {
  const run = readFileSync('.github/agents/diary-run.ts', 'utf8');
  const fromComment = run.slice(run.indexOf('async function fromComment'), run.indexOf('await record(', run.indexOf('async function fromComment')));
  expect(fromComment).toMatch(/!issue\.pull_request && answersQuestion\(/);
});
