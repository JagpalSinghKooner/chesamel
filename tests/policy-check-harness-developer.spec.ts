// #658 (ADR-0014, amending ADR-0013 decision 1): a Harness Developer pull
// request is judged by its files, like any other Role's. A green
// `Agent review` clears it, except the guardrails (the gates, code that runs
// with secrets and the dependency files since #1160, page deletion, URLs and
// redirects, forms and HubSpot: PM_ONLY_PATHS), which wait for the Project
// Manager. #630's PM_ONLY_ROLES is gone.

import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import * as policy from '../.github/policy/policy';
import { APPROVAL_ONLY_MARKER, PROJECT_MANAGER, evaluate, report, type ChangedFile, type PolicyInput } from '../.github/policy/policy';
import { outOfScope, type Scopes } from '../.github/policy/scope';

const HEAD = 'head0000';
const scopes = JSON.parse(readFileSync('site-agents/scopes.json', 'utf8')) as Scopes;
const file = (filename: string, status: ChangedFile['status'] = 'modified'): ChangedFile => ({ filename, status });

const pr = (role: string, files: ChangedFile[], over: Partial<PolicyInput> = {}): PolicyInput => ({
  author: 'chesamel-bot[bot]',
  headSha: HEAD,
  body: 'Ticket: #700',
  commitMessages: ['Work (#700)'],
  files,
  reviews: [],
  isChangeRequest: false,
  scope: { scopes, ticket: 700, role, contents: {} },
  agentReviewGreen: true,
  ...over,
});

// Harness work off the Project Manager's list: it clears on a green review.
const CLEARS: [string, ChangedFile[]][] = [
  ['a changed engine test', [file('tests/site-agents-engine.spec.ts')]],
  ['a new engine test', [file('tests/site-agents-new.spec.ts', 'added')]],
  ['a handoff doc', [file('docs/agents/handoff.md')]],
  ['a new hiccup file', [file('docs/agents/hiccups/2026-12-06-700-x.md', 'added')]],
];

// The guardrails: still the Project Manager's, whatever the Role. Since #1160
// (ADR-0019 decision 5) also the code that runs with secrets (engine rules,
// actions, scripts) and the dependency files.
const GUARDRAILS = [
  '.github/workflows/x.yml',
  '.github/policy/policy.ts',
  '.github/CODEOWNERS',
  'site-agents/scopes.json',
  '.claude/settings.json',
  'AGENTS.md',
  '.github/agents/engine.ts',
  '.github/actions/api-budget/budget.mjs',
  'scripts/bot-token.mjs',
  'package.json',
  'package-lock.json',
  '.node-version',
];

test('PM_ONLY_ROLES is gone: no Role waits for the Project Manager whatever it changes (ADR-0014)', () => {
  expect('PM_ONLY_ROLES' in policy).toBe(false);
  const source = readFileSync('.github/policy/policy.ts', 'utf8');
  // Named only in a comment saying it went.
  expect(source).not.toMatch(/PM_ONLY_ROLES\s*[:.=[]|PM_ONLY_ROLE_REASON/);
  expect(readFileSync('.github/policy/run.ts', 'utf8')).not.toContain('or is a Harness Developer pull request');
});

for (const [what, files] of CLEARS) {
  test(`harness developer: ${what} passes with a green Agent review and every other check green`, () => {
    const result = evaluate(pr('harness-developer', files));
    expect(result.conclusion).toBe('success');
    expect(result.failures).toEqual([]);
  });

  test(`harness developer: ${what} never waits for the Project Manager without a review`, () => {
    const result = evaluate(pr('harness-developer', files, { agentReviewGreen: false }));
    expect(result.failures.map((f) => f.rule)).not.toContain('risky-path');
  });
}

for (const guardrail of GUARDRAILS) {
  test(`harness developer: ${guardrail} waits for the Project Manager, even with a green Agent review`, () => {
    const result = evaluate(pr('harness-developer', [file(guardrail), file('docs/agents/handoff.md')]));
    expect(result.conclusion).toBe('failure');
    expect(result.failures.map((f) => f.rule)).toEqual(['risky-path']);
    expect(result.approvalOnly).toBe(true);
    // Only the guardrail is named for the Project Manager; the doc isn't.
    expect(result.failures[0].files).toEqual([`${guardrail} (a rule or risky path)`]);
    const out = report(result);
    expect(out.title).toBe("Waiting for the Project Manager's approval (approval only)");
    expect(out.summary).toContain(APPROVAL_ONLY_MARKER);
    expect(out.summary).not.toContain('ADR-0013 decision 1');
  });

  test(`harness developer: ${guardrail} passes with the Project Manager's approval on the head`, () => {
    const reviews = [{ user: PROJECT_MANAGER, state: 'APPROVED', commit_id: HEAD, submitted_at: '2026-12-06T10:00:00Z' }];
    expect(evaluate(pr('harness-developer', [file(guardrail)], { reviews })).conclusion).toBe('success');
    // An approval of an older commit doesn't count.
    const old = [{ ...reviews[0], commit_id: 'old00000' }];
    expect(evaluate(pr('harness-developer', [file(guardrail)], { reviews: old })).conclusion).toBe('failure');
  });
}

test('harness developer and developer are judged alike on the same files', () => {
  for (const files of [...CLEARS.map(([, f]) => f), ...GUARDRAILS.map((g) => [file(g)])]) {
    for (const green of [true, false]) {
      const ours = evaluate(pr('harness-developer', files, { agentReviewGreen: green }));
      const theirs = evaluate(pr('developer', files, { agentReviewGreen: green }));
      // Role scope differs between the two Roles; the Project Manager's waits never do.
      expect(ours.failures.filter((f) => f.rule === 'risky-path')).toEqual(theirs.failures.filter((f) => f.rule === 'risky-path'));
    }
  }
});

test("harness developer: the Project Manager's own pull request passes", () => {
  expect(evaluate(pr('harness-developer', [file('.github/workflows/x.yml')], { author: PROJECT_MANAGER })).conclusion).toBe('success');
});

test('harness developer scope: the gates, the engine and its tests; never the site, ADRs or the glossary', () => {
  const scope = (files: ChangedFile[]) => outOfScope(files, { scopes, ticket: 700, role: 'harness-developer', contents: {} });
  const own = [
    file('.github/workflows/role-x.yml'),
    file('.github/policy/policy.ts'),
    file('.github/CODEOWNERS'),
    file('site-agents/scopes.json'),
    file('.claude/settings.json'),
    file('AGENTS.md'),
    file('.github/agents/engine.ts'),
    file('.github/actions/api-budget/budget.mjs'),
    file('.github/ISSUE_TEMPLATE/x.md'),
    file('docs/agents/handoff.md'),
    file('docs/agents/hiccups/2026-12-01-131-session-name.md'),
    file('scripts/x.mjs'),
    file('tests/site-agents-x.spec.ts', 'added'),
    file('tests/policy-check.spec.ts'),
  ];
  expect(scope(own)).toEqual([]);
  const never = ['src/components/atoms/Button.astro', 'public/_redirects', 'urls/live.json', 'docs/adr/0014-x.md', 'GLOSSARY.md', 'tests/smoke.spec.ts'];
  expect(scope(never.map((f) => file(f)))).toEqual(never);
});
