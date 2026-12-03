import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { actsOnProduction, manualSummary } from '../.github/agents/production-rules';

// A manual production check only reports (#256, the Project Manager's option
// B on 3 Dec 2026): a workflow_dispatch run, with or without `url`, opens no
// production-red issue and never rolls back; it reports in its run summary.
// The check after every merge keeps its rollback.

const w = readFileSync('.github/workflows/production-check.yml', 'utf8');
const job = (name: string) => {
  const start = w.indexOf(`\n  ${name}:\n`);
  const next = w.slice(start + 1).search(/\n {2}[a-z-]+:\n/);
  return next === -1 ? w.slice(start) : w.slice(start, start + 1 + next);
};
const jobIf = (name: string) => job(name).match(/^ {4}if: (.*)$/m)?.[1] ?? '';

test('actsOnProduction: only the check after a merge acts; a manual run never does', () => {
  expect(actsOnProduction('push')).toBe(true);
  expect(actsOnProduction('workflow_dispatch')).toBe(false);
  // A local run of the scripts has no event and acts, as before.
  expect(actsOnProduction(undefined)).toBe(true);
  expect(actsOnProduction('')).toBe(true);
});

test('production-check.yml: the rollback job runs only on a push, so a manual run without url never rolls back or opens an issue', () => {
  expect(jobIf('rollback')).toContain("github.event_name == 'push'");
  expect(jobIf('rollback')).toContain("needs.check.outputs.red == 'true'");
  // The rollback and the production-red issue both live in this job alone.
  expect(job('rollback')).toContain('node .github/agents/production-rollback.ts');
  expect(job('rollback')).toContain('node .github/agents/production-red.ts');
  expect(w.match(/node \.github\/agents\/production-rollback\.ts/g)).toHaveLength(1);
});

test('production-check.yml: the green job runs only on a push, so a manual run never comments on a production-red issue', () => {
  expect(jobIf('green')).toContain("github.event_name == 'push'");
  expect(job('green')).toContain('node .github/agents/production-red.ts');
  expect(w.match(/node \.github\/agents\/production-red\.ts/g)).toHaveLength(2);
});

test('production-check.yml: a manual run reports in its run summary, from the check job, which holds no secret', () => {
  const check = job('check');
  const step = check.slice(check.indexOf('- name: Report a manual run'));
  expect(step).toMatch(/if: always\(\) && github\.event_name == 'workflow_dispatch'/);
  expect(step).toContain('node .github/agents/production-summary.ts');
  expect(step).toContain('RED: ${{ steps.pages.outputs.red }}');
  expect(check).not.toMatch(/secrets\.|environment:/);
  // The workflow still runs after every merge and by hand.
  expect(w).toMatch(/on:\n\s+push:\n\s+branches: \[main\]\n\s+workflow_dispatch:/);
});

test('manualSummary: red names the failing pages and says nothing was changed', () => {
  const out = manualSummary({
    url: 'https://chesamel.pages.dev',
    outcome: 'failure',
    red: 'true',
    failures: [{ page: '/who-we-are/', error: 'expected 200, got 404' }],
  });
  expect(out).toContain('## Manual production check');
  expect(out).toContain('**Red:** pages failed twice on https://chesamel.pages.dev');
  expect(out).toContain('- `/who-we-are/`: expected 200, got 404');
  expect(out).toContain('rolled nothing back, opened or commented on no `production-red` issue');
});

test('manualSummary: green, and a check that never finished', () => {
  expect(manualSummary({ url: 'https://x.chesamel.pages.dev', outcome: 'success', red: 'false', failures: [] })).toContain(
    '**Green:** every page passed on https://x.chesamel.pages.dev.',
  );
  expect(manualSummary({ url: 'https://chesamel.pages.dev', outcome: 'skipped', red: '', failures: [] })).toContain(
    '**Not finished:** the page check ended `skipped`',
  );
});

// The scripts check the event again, before any network call.

const script = (file: string, env: Record<string, string>) =>
  execFileSync('node', [`.github/agents/${file}`], {
    env: { PATH: process.env.PATH ?? '', GITHUB_TOKEN: 'none', GITHUB_REPOSITORY: 'example/none', ...env },
    encoding: 'utf8',
  });

test('production-rollback.ts: a manual run rolls nothing back and touches no API', () => {
  const dir = mkdtempSync(join(tmpdir(), 'manual-check-'));
  try {
    const file = join(dir, 'rollback.json');
    script('production-rollback.ts', {
      GITHUB_EVENT_NAME: 'workflow_dispatch',
      SHA: 'abc1234',
      ROLLBACK_FILE: file,
      CLOUDFLARE_API_TOKEN: 'none',
      CLOUDFLARE_ACCOUNT_ID: 'none',
      CLOUDFLARE_PAGES_PROJECT: 'none',
    });
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({
      rolledBack: false,
      reason: 'a workflow_dispatch run only reports, so nothing was rolled back',
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('production-red.ts: a manual run opens and comments on nothing, in either mode', () => {
  for (const mode of ['red', 'green']) {
    const out = script('production-red.ts', { GITHUB_EVENT_NAME: 'workflow_dispatch', MODE: mode, SHA: 'abc1234', RUN_URL: 'https://example.invalid/run' });
    expect(out).toContain('A workflow_dispatch run only reports: no production-red issue or comment');
  }
});

test('production-summary.ts: writes the manual run summary', () => {
  const dir = mkdtempSync(join(tmpdir(), 'manual-check-'));
  try {
    const summary = join(dir, 'summary.md');
    const failures = join(dir, 'failures.json');
    writeFileSync(
      failures,
      JSON.stringify({
        suites: [{ specs: [{ title: '/contact-us/ loads without errors', ok: false, tests: [{ results: [{ status: 'failed', error: { message: 'Error: status 500' } }] }] }] }],
      }),
    );
    script('production-summary.ts', {
      CHECK_URL: 'https://chesamel.pages.dev',
      PAGES_OUTCOME: 'failure',
      RED: 'true',
      FAILURES_FILE: failures,
      GITHUB_STEP_SUMMARY: summary,
    });
    const out = readFileSync(summary, 'utf8');
    expect(out).toContain('**Red:** pages failed twice on https://chesamel.pages.dev');
    expect(out).toContain('- `/contact-us/`: Error: status 500');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
