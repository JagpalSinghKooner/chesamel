// #935 (the Project Manager, Q4): a Slack request's pull requests are held to
// the Requester line and quote rule, as a `change-request`'s are. run.ts sets
// isChangeRequest through heldToRequester() once it has read `slack`.

import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { evaluate, heldToRequester, type PolicyInput } from '../.github/policy/policy';

const SHA = 'a'.repeat(40);
const SLACK = { request: 40, approvedBy: 'Sam' };

const base = (over: Partial<PolicyInput> = {}): PolicyInput => ({
  author: 'chesamel-bot[bot]',
  headSha: SHA,
  body: 'Ticket: #12',
  commitMessages: ['Change the hero (#12)'],
  files: [{ filename: 'src/content/pages/about.md', status: 'modified' }],
  reviews: [],
  isChangeRequest: false,
  ...over,
});

// As run.ts builds it: the parent read first, then `slack`, then the rule.
const slackPr = (body: string, slack: PolicyInput['slack'] = SLACK): PolicyInput => {
  const input = base({ body, slack });
  input.isChangeRequest = heldToRequester(input.isChangeRequest, input.slack);
  return input;
};

test.describe('heldToRequester', () => {
  test('a change-request parent or a Slack request holds the pull request to the rule', () => {
    expect(heldToRequester(true, null)).toBe(true);
    expect(heldToRequester(false, SLACK)).toBe(true);
    expect(heldToRequester(true, SLACK)).toBe(true);
  });

  test('neither leaves it as before', () => {
    expect(heldToRequester(false, null)).toBe(false);
    expect(heldToRequester(false, undefined)).toBe(false);
  });
});

test.describe("a Slack request's pull request carries the Requester line and quote (#935)", () => {
  test('with both, and Approved in Slack, it passes', () => {
    const result = evaluate(slackPr('Ticket: #12\n\nRequester: Priya\n\n> Change the hero text on the About page.'));
    expect(result.conclusion).toBe('success');
  });

  test('a handed-over request names the original Requester plus "handed to" (Q45), and passes', () => {
    const result = evaluate(slackPr('Ticket: #12\n\nRequester: Priya, handed to Sam\n\n> Change the hero text on the About page.'));
    expect(result.conclusion).toBe('success');
  });

  test('missing the line fails, not approval only, naming the request', () => {
    const result = evaluate(slackPr('Ticket: #12\n\n> Change the hero text on the About page.'));
    expect(result.conclusion).toBe('failure');
    expect(result.failures.map((f) => f.rule)).toEqual(['requester']);
    expect(result.approvalOnly).toBe(false);
    expect(result.failures[0].message).toContain('Slack request #40');
    expect(result.failures[0].message).toContain('a `Requester: <name>` line');
  });

  test('missing the quote fails', () => {
    const result = evaluate(slackPr('Ticket: #12\n\nRequester: Priya'));
    expect(result.failures.map((f) => f.rule)).toEqual(['requester']);
    expect(result.failures[0].message).toContain("the Requester's original words, quoted");
  });

  test('beside a missing Approve in Slack, both fail and it is no longer approval only', () => {
    const result = evaluate(slackPr('Ticket: #12', { request: 40, approvedBy: null }));
    expect(result.failures.map((f) => f.rule)).toEqual(['requester', 'slack-approval']);
    expect(result.approvalOnly).toBe(false);
  });

  test("a change-request's message is unchanged", () => {
    const result = evaluate(base({ isChangeRequest: true }));
    expect(result.failures[0].message).toBe(
      "A Change Request's pull request body is missing a `Requester: <name>` line and the Requester's original words, quoted (`> …`).",
    );
  });

  test('a pull request of neither needs no Requester', () => {
    const input = base({ slack: null });
    input.isChangeRequest = heldToRequester(input.isChangeRequest, input.slack);
    expect(evaluate(input).conclusion).toBe('success');
  });
});

test('run.ts applies the rule after reading the Slack request', () => {
  const src = readFileSync('.github/policy/run.ts', 'utf8');
  const read = src.indexOf('input.slack = await slackApproval(pr);');
  const held = src.indexOf('input.isChangeRequest = heldToRequester(input.isChangeRequest, input.slack);');
  const judged = src.indexOf('waitsOnReview(evaluate(input))');
  expect(read).toBeGreaterThan(-1);
  expect(held).toBeGreaterThan(read);
  expect(judged).toBeGreaterThan(held);
});

test("every pull-request Role's run rules say to copy the Requester line and quote", () => {
  for (const role of ['developer', 'content-writer', 'seo-specialist']) {
    const rules = readFileSync(`.github/agents/run-${role}.md`, 'utf8');
    expect(rules, role).toContain("a Change Request's or a Slack request's ticket), copy that line as written");
  }
});
