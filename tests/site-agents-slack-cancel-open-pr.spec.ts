// #933 (follow-up of #921; ADR-0016 decisions 13 and 33, Q1 and Q14): when a
// Slack request is cancelled, a ticket with an open pull request counts as
// started, so it goes to the Project Manager instead of closing; a part
// already live is never undone automatically.

import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { cancelPlan, ticketsWithOpenPulls } from '../.github/agents/slack-summary.ts';
import { IN_PROGRESS, NEEDS_INFO } from '../.github/agents/engine.ts';

test.describe('cancel counts an open pull request as started (#933)', () => {
  test('a ticket with an open pull request goes to the Project Manager, whatever its labels', () => {
    const plan = cancelPlan([
      { number: 1, open: true, labels: ['role:developer'], openPr: true },
      { number: 2, open: true, labels: ['role:developer', 'ready-for-agent'], openPr: false },
      { number: 3, open: true, labels: ['role:designer', IN_PROGRESS], openPr: true },
      { number: 4, open: true, labels: ['role:content-writer'] },
      // waiting with needs-info, but its pull request is open: started
      { number: 6, open: true, labels: ['role:developer', NEEDS_INFO], openPr: true },
    ]);
    expect(plan).toEqual({ close: [2, 4], toPM: [1, 3, 6] });
  });

  test('a closed ticket (its part live, or already closed) is never touched, open pull request or not', () => {
    expect(cancelPlan([{ number: 5, open: false, labels: ['role:developer'], openPr: true }])).toEqual({ close: [], toPM: [] });
  });

  test("an open pull request is matched to its ticket by its Ticket line, else its branch", () => {
    const tickets = ticketsWithOpenPulls([
      { body: 'Ticket: #12\n\nSomething', head: { ref: 'feature-x' } },
      { body: null, head: { ref: '34-slug' } },
      { body: 'No ticket line', head: { ref: 'main-fix' } },
    ]);
    expect([...tickets].sort((a, b) => a - b)).toEqual([12, 34]);
    expect(ticketsWithOpenPulls([]).size).toBe(0);
  });

  test("the cancel runner reads the open pull requests and passes them to the rule", () => {
    const source = readFileSync('.github/agents/slack-receive.ts', 'utf8');
    const cancel = source.slice(source.indexOf('async function cancel('));
    expect(cancel).toContain("ticketsWithOpenPulls(await all");
    expect(cancel).toMatch(/openPr: withPr\.has\(c\.number\)/);
  });
});
