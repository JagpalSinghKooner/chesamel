// #430 (ADR-0011): a green `Agent review` on the head commit, with every other
// check green, clears the `Policy check`'s approval-only waits, except the
// Project Manager's list: the gates, code that runs with secrets and the
// dependency files (#1160), a deleted or renamed page, URLs and redirects, and
// forms and HubSpot. Production-red is never cleared by it.

import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import {
  APPROVAL_ONLY_MARKER,
  AWAITS_REVIEW_MARKER,
  PM_ONLY_PATHS,
  evaluate,
  report,
  reviewCleared,
  type ChangedFile,
  type CheckRunState,
  type PolicyInput,
} from '../.github/policy/policy';
import { GLOBAL_CSS_BASE } from '../.github/policy/fixtures';
import type { Scopes } from '../.github/policy/scope';

const HEAD = 'head0000';
const scopes = JSON.parse(readFileSync('site-agents/scopes.json', 'utf8')) as Scopes;

const file = (filename: string, status: ChangedFile['status'] = 'modified', previous_filename?: string): ChangedFile => ({
  filename,
  status,
  ...(previous_filename ? { previous_filename } : {}),
});

const pr = (over: Partial<PolicyInput>): PolicyInput => ({
  author: 'chesamel-bot[bot]',
  headSha: HEAD,
  body: 'Ticket: #123',
  commitMessages: ['Work (#123)'],
  files: [],
  reviews: [],
  isChangeRequest: false,
  ...over,
});

const developer = (files: ChangedFile[]) => ({
  scope: { scopes, ticket: 123, role: 'developer', contents: {} },
  files,
});

// Cleared by a green Agent review (Q3's "no longer wait" list).
const CLEARED: [string, Partial<PolicyInput>][] = [
  ['the theme roles', { files: [file('src/styles/theme.css')] }],
  ['the theme data', { files: [file('src/data/theme.ts')] }],
  ['the design system colours', { files: [file('src/design-system/colours.ts')] }],
  ['a changed @theme token in global.css', { files: [file('src/styles/global.css')], globalCss: { base: GLOBAL_CSS_BASE, head: GLOBAL_CSS_BASE.replace('83rem', '80rem') } }],
  ['a changed test', { files: [file('tests/pages.ts')] }],
  ['a deleted test', { files: [file('tests/smoke.spec.ts', 'removed')] }],
  ['the agent docs', { files: [file('docs/agents/handoff.md')] }],
  ['a changed hiccup file', { files: [file('docs/agents/hiccups/2026-12-01-131-session-name.md')] }],
  ['the glossary', { files: [file('GLOSSARY.md')] }],
  ['an out-of-scope Component change by the SEO Specialist', { scope: { scopes, ticket: 123, role: 'seo-specialist', contents: {} }, files: [file('src/components/atoms/Button.astro')] }],
  ['a pull request with no ticket', { scope: { scopes, ticket: null, role: null, problem: 'no `Ticket: #<n>` line and no `<n>-slug` branch', contents: {} }, files: [file('src/components/atoms/Button.astro')] }],
  ['the Developer changing GLOSSARY.md and a test', developer([file('GLOSSARY.md'), file('tests/pages.ts')])],
];

// Still the Project Manager's after a green Agent review (Q3's exceptions).
const PM_LIST: [string, ChangedFile][] = [
  ['a workflow', file('.github/workflows/ci.yml')],
  ['the policy script', file('.github/policy/policy.ts')],
  ['a Role file', file('site-agents/developer/role.md')],
  ['scopes.json', file('site-agents/scopes.json')],
  ['a hook', file('.claude/hooks/no-ai-attribution.sh')],
  ['AGENTS.md', file('AGENTS.md')],
  ['an ADR', file('docs/adr/0011-new.md', 'added')],
  ['a file moved out of the ADRs', file('docs/notes.md', 'renamed', 'docs/adr/0001-old.md')],
  ['a deleted page', file('src/pages/careers.astro', 'removed')],
  ['a deleted content file', file('src/content/insights/old-post.md', 'removed')],
  ['a renamed page', file('src/pages/team.astro', 'renamed', 'src/pages/people.astro')],
  ['a renamed content file', file('src/content/insights/new.md', 'renamed', 'src/content/insights/old.md')],
  ['the redirects', file('public/_redirects')],
  ['the headers', file('public/_headers')],
  ['the URL inventory', file('urls/live.json')],
  ['the Astro config', file('astro.config.mjs')],
  ['the forms data', file('src/data/forms.ts')],
  ['the consent data', file('src/data/consent.ts')],
  ['the Form organism', file('src/components/organisms/Form.astro')],
  ['the cookie banner', file('src/components/organisms/CookieBanner.astro')],
  ['the form field', file('src/components/molecules/FormField.astro')],
  ['the form library', file('src/components/lib/form.ts')],
  ['the form styles', file('src/components/lib/form-styles.ts')],
  // #1160 (ADR-0019 decision 5): code that runs with secrets, and what it installs.
  ['an engine rule file', file('.github/agents/engine.ts')],
  ['a Role run rule file', file('.github/agents/run-developer.md')],
  ['an action', file('.github/actions/api-budget/budget.mjs')],
  ['a new action', file('.github/actions/x/action.yml', 'added')],
  ['a script', file('scripts/bot-token.mjs')],
  ['a new script', file('scripts/x.mjs', 'added')],
  ['the package file', file('package.json')],
  ['the lock file', file('package-lock.json')],
  ['the Node version', file('.node-version')],
];

test.describe('a green Agent review clears waits outside the Project Manager\'s list (#430)', () => {
  for (const [what, over] of CLEARED) {
    test(`${what} waits for the review without one`, () => {
      const result = evaluate(pr(over));
      expect(result.conclusion).toBe('failure');
      expect(result.approvalOnly).toBe(true);
      expect(result.failures.map((f) => f.rule)).not.toContain('risky-path');
      const { title, summary } = report(result);
      expect(title).toBe('Waiting for a green Agent review (approval only)');
      expect(summary).toContain(APPROVAL_ONLY_MARKER);
      expect(summary).toContain(AWAITS_REVIEW_MARKER);
    });

    test(`${what} passes with a green Agent review`, () => {
      const result = evaluate(pr({ ...over, agentReviewGreen: true }));
      expect(result.conclusion).toBe('success');
      expect(result.reviewCleared).toBe(true);
      expect(report(result).title).toBe('Passed: cleared by a green Agent review (#430)');
    });
  }

  for (const [what, f] of PM_LIST) {
    test(`${what} still waits for the Project Manager after a green Agent review`, () => {
      const result = evaluate(pr({ files: [f], agentReviewGreen: true }));
      expect(result.conclusion).toBe('failure');
      expect(result.failures.map((x) => x.rule)).toEqual(['risky-path']);
      expect(result.approvalOnly).toBe(true);
      const { title, summary } = report(result);
      expect(title).toBe("Waiting for the Project Manager's approval (approval only)");
      expect(summary).not.toContain(AWAITS_REVIEW_MARKER);
    });
  }

  test("a mix waits only for the Project Manager's file once the review is green", () => {
    const result = evaluate(pr({ files: [file('GLOSSARY.md'), file('public/_redirects')], agentReviewGreen: true }));
    expect(result.failures).toHaveLength(1);
    expect(result.failures[0].rule).toBe('risky-path');
    expect(result.failures[0].files).toEqual(['public/_redirects (a rule or risky path)']);
  });

  test('a mix names both waits without a review', () => {
    const result = evaluate(pr({ files: [file('GLOSSARY.md'), file('public/_redirects')] }));
    expect(result.failures.map((f) => f.rule)).toEqual(['risky-path', 'awaits-review']);
    expect(report(result).title).toBe("Waiting for the Project Manager's approval (approval only)");
  });

  test("the Project Manager's approval still clears everything without a review", () => {
    const result = evaluate(pr({ files: [file('GLOSSARY.md'), file('AGENTS.md')], reviews: [{ user: 'JagpalSinghKooner', state: 'APPROVED', commit_id: HEAD, submitted_at: '2026-12-05T12:00:00Z' }] }));
    expect(result.conclusion).toBe('success');
    expect(result.reviewCleared).toBe(false);
    expect(report(result).title).toBe('Passed: approved by, or opened by, the Project Manager');
  });

  test('a green Agent review never clears production-red', () => {
    const result = evaluate(pr({ files: [file('GLOSSARY.md')], agentReviewGreen: true, productionRed: 175 }));
    expect(result.failures.map((f) => f.rule)).toEqual(['production-red']);
    expect(report(result).title).toBe('Held while production is red (approval only)');
  });

  test('a green Agent review never clears AI attribution or a missing Requester', () => {
    const result = evaluate(
      pr({ files: [file('GLOSSARY.md')], agentReviewGreen: true, isChangeRequest: true, commitMessages: ['x\n\nCo-Authored-By: Claude <x>'] }),
    );
    expect(result.failures.map((f) => f.rule)).toEqual(['ai-attribution', 'requester']);
    expect(result.approvalOnly).toBe(false);
  });

  test('the Project Manager\'s list is the ticket\'s gates, URLs and redirects, and forms and HubSpot', () => {
    expect(PM_ONLY_PATHS.slice(0, 6)).toEqual(['.github/workflows/**', '.github/policy/**', 'site-agents/**', '.claude/**', 'AGENTS.md', 'docs/adr/**']);
    expect(PM_ONLY_PATHS).not.toContain('GLOSSARY.md');
    expect(PM_ONLY_PATHS).not.toContain('docs/agents/**');
    expect(PM_ONLY_PATHS).not.toContain('src/styles/theme.css');
  });

  test('#1160: code that runs with secrets and the dependency files are on the Project Manager\'s list, nothing removed', () => {
    for (const p of ['.github/agents/**', '.github/actions/**', 'scripts/**', 'package.json', 'package-lock.json', '.node-version']) {
      expect(PM_ONLY_PATHS, p).toContain(p);
    }
    // 25 with #1160, less `.github/CODEOWNERS`, which #1049 removed.
    expect(PM_ONLY_PATHS).toHaveLength(24);
  });

  test('#1160: a nested package.json or a lookalike name stays off the list', () => {
    for (const name of ['tools/package.json', 'scripts-old/x.mjs', '.github/agents-x/y.ts', 'docs/.node-version']) {
      const result = evaluate(pr({ files: [file(name)], agentReviewGreen: true }));
      expect(result.failures.map((f) => f.rule), name).not.toContain('risky-path');
    }
  });
});

const run = (name: string, conclusion: string | null, id: number, app = 'some-app'): CheckRunState => ({ name, conclusion, id, app: { slug: app } });
const ALL_GREEN = [
  run('Build and test', 'success', 1),
  run('URL parity on Preview', 'success', 2),
  run('Cloudflare Pages', 'success', 3, 'cloudflare-workers-and-pages'),
  run('Agent review', 'success', 4, 'chesamel-bot'),
];

test.describe('reviewCleared() reads the head commit\'s checks (#430)', () => {
  test('a passing Agent review from chesamel-bot and every other check green clears', () => {
    expect(reviewCleared(ALL_GREEN)).toBe(true);
  });

  test('no Agent review does not clear', () => {
    expect(reviewCleared(ALL_GREEN.slice(0, 3))).toBe(false);
  });

  test('an Agent review from another App does not clear', () => {
    expect(reviewCleared([...ALL_GREEN.slice(0, 3), run('Agent review', 'success', 4, 'github-actions')])).toBe(false);
  });

  for (const conclusion of ['failure', 'neutral', 'action_required', null]) {
    test(`an Agent review ending ${conclusion} does not clear (Behind main, Blocked, Rebase, running)`, () => {
      expect(reviewCleared([...ALL_GREEN.slice(0, 3), run('Agent review', conclusion, 4, 'chesamel-bot')])).toBe(false);
    });
  }

  for (const name of ['Build and test', 'URL parity on Preview', 'Cloudflare Pages']) {
    test(`a red or missing ${name} does not clear`, () => {
      expect(reviewCleared(ALL_GREEN.filter((r) => r.name !== name))).toBe(false);
      expect(reviewCleared(ALL_GREEN.map((r) => (r.name === name ? { ...r, conclusion: 'failure' } : r)))).toBe(false);
    });
  }

  test('the newest run of a check counts: a re-run green after red clears, red after green does not', () => {
    expect(reviewCleared([...ALL_GREEN, run('Build and test', 'failure', 0)])).toBe(true);
    expect(reviewCleared([...ALL_GREEN, run('Build and test', 'failure', 9)])).toBe(false);
    expect(reviewCleared([...ALL_GREEN, run('Agent review', 'failure', 9, 'chesamel-bot')])).toBe(false);
  });
});

test.describe('the Policy check runs again after a verdict (#430)', () => {
  const yml = readFileSync('.github/workflows/review.yml', 'utf8');
  const job = yml.slice(yml.indexOf('\n  policy:\n'));

  test("review.yml's policy job starts policy.yml on main after the verdict, holding no secret", () => {
    expect(job).toContain('needs: [gate, verdict]');
    expect(job).toContain("needs.verdict.result == 'success'");
    expect(job).toContain('gh workflow run policy.yml --repo "$GITHUB_REPOSITORY" --ref main -f pr="$PR"');
    expect(job).toMatch(/permissions:\n\s+actions: write[^\n]*\n\s+steps:/);
    expect(job).not.toContain('secrets.');
    expect(job).not.toContain('environment:');
  });

  test('run.ts reads the head\'s checks with the App token and only @mentions for the Project Manager\'s list', () => {
    const src = readFileSync('.github/policy/run.ts', 'utf8');
    expect(src).toContain('reviewCleared(await headChecks(headSha))');
    expect(src).toMatch(/headChecks[\s\S]*checkToken/);
    expect(src).toContain("result.failures.find((f) => f.rule === 'risky-path')");
  });
});
