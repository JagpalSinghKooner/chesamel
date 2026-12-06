// #630 (ADR-0013 decision 1): every pull request whose ticket carries
// `role:harness-developer` waits for the Project Manager's approval, whatever
// it changes. A green `Agent review` never clears it.

import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { APPROVAL_ONLY_MARKER, PM_ONLY_ROLES, PROJECT_MANAGER, evaluate, report, type ChangedFile, type PolicyInput } from '../.github/policy/policy';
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

// Files that, under another Role, would wait for no one or only for a green review.
const QUIET: [string, ChangedFile[]][] = [
  ['a script', [file('scripts/x.mjs')]],
  ['a new engine test', [file('tests/site-agents-new.spec.ts', 'added')]],
  ['a new hiccup file', [file('docs/agents/hiccups/2026-12-06-700-x.md', 'added')]],
];

test('the Harness Developer is the one Role whose every pull request waits for the Project Manager', () => {
  expect(PM_ONLY_ROLES).toEqual(['harness-developer']);
});

for (const [what, files] of QUIET) {
  test(`harness developer: ${what} still waits for the Project Manager with a green Agent review`, () => {
    const result = evaluate(pr('harness-developer', files));
    expect(result.conclusion).toBe('failure');
    expect(result.failures.map((f) => f.rule)).toEqual(['risky-path']);
    expect(result.approvalOnly).toBe(true);
    const named = result.failures[0].files!;
    for (const f of files) expect(named).toContain(`${f.filename} (a Harness Developer pull request, ADR-0013)`);
    const out = report(result);
    expect(out.title).toBe("Waiting for the Project Manager's approval (approval only)");
    expect(out.summary).toContain(APPROVAL_ONLY_MARKER);
  });

  test(`harness developer: ${what} passes with the Project Manager's approval on the head`, () => {
    const reviews = [{ user: PROJECT_MANAGER, state: 'APPROVED', commit_id: HEAD, submitted_at: '2026-12-06T10:00:00Z' }];
    expect(evaluate(pr('harness-developer', files, { reviews })).conclusion).toBe('success');
    // An approval of an older commit doesn't count.
    const old = [{ ...reviews[0], commit_id: 'old00000' }];
    expect(evaluate(pr('harness-developer', files, { reviews: old })).conclusion).toBe('failure');
  });

  test(`control: ${what} under role:developer passes with a green Agent review`, () => {
    expect(evaluate(pr('developer', files)).conclusion).toBe('success');
  });
}

test('harness developer: a gate it changes is named once, for its own reason', () => {
  const result = evaluate(pr('harness-developer', [file('.github/workflows/x.yml'), file('scripts/x.mjs')]));
  expect(result.failures.map((f) => f.rule)).toEqual(['risky-path']);
  expect(result.failures[0].files).toEqual(['.github/workflows/x.yml (a rule or risky path)', 'scripts/x.mjs (a Harness Developer pull request, ADR-0013)']);
});

test("harness developer: the Project Manager's own pull request passes", () => {
  expect(evaluate(pr('harness-developer', [file('scripts/x.mjs')], { author: PROJECT_MANAGER })).conclusion).toBe('success');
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
