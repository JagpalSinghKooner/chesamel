import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';

// status.yml skips an idle `Agent review` sweep (#222, Q19): a `schedule` run
// that didn't fail wakes nothing. A sweep that starts a review updates the
// status when that review's own run (a `workflow_dispatch`) finishes.
//
// The job's `if` is evaluated here against fixture events, so the test checks
// what GitHub would decide, not the wording. The evaluator covers only what
// that `if` uses: strings, `==`, `!=`, `!`, `&&`, `||`, brackets, `contains`,
// `fromJSON` and `github.` paths (with `.*.` for an array's field).

const workflow = parse(readFileSync('.github/workflows/status.yml', 'utf8'));
const condition: string = workflow.jobs.status.if;

const contains = (haystack: unknown, needle: unknown) =>
  Array.isArray(haystack)
    ? haystack.some((x) => String(x).toLowerCase() === String(needle).toLowerCase())
    : String(haystack ?? '').toLowerCase().includes(String(needle ?? '').toLowerCase());

const read = (github: unknown, path: string): unknown => {
  let value: unknown = github;
  const parts = path.split('.').slice(1);
  for (let i = 0; i < parts.length; i++) {
    if (parts[i] === '*') {
      const rest = parts.slice(i + 1).join('.');
      return Array.isArray(value) ? value.map((item) => read(item, rest ? `item.${rest}` : 'item')) : [];
    }
    value = value == null ? undefined : (value as Record<string, unknown>)[parts[i]];
  }
  return value ?? null;
};

const runs = (github: Record<string, unknown>): boolean => {
  const js = condition
    .replace(/\bgithub(\.(?:[A-Za-z_][\w-]*|\*))+/g, (path) => `read(github, ${JSON.stringify(path)})`)
    .replace(/\bfromJSON\(/g, 'JSON.parse(')
    .replace(/==/g, '===')
    .replace(/!===/g, '!==');
  return Boolean(new Function('github', 'read', 'contains', `return (${js});`)(github, read, contains));
};

const finished = (name: string, event: string, conclusion: string) => ({
  event_name: 'workflow_run',
  event: { action: 'completed', workflow_run: { name, event, conclusion } },
});

test.describe('status.yml skips an idle Agent review sweep (#222)', () => {
  test('a scheduled Agent review run that succeeded is skipped', () => {
    expect(runs(finished('Agent review', 'schedule', 'success'))).toBe(false);
  });

  test('a scheduled Agent review run that was cancelled or skipped is skipped too', () => {
    for (const conclusion of ['cancelled', 'skipped', 'neutral']) {
      expect(runs(finished('Agent review', 'schedule', conclusion)), conclusion).toBe(false);
    }
  });

  test('a scheduled Agent review run that failed still wakes it', () => {
    expect(runs(finished('Agent review', 'schedule', 'failure'))).toBe(true);
  });

  test('a review started by the sweep or by hand (workflow_dispatch) still wakes it', () => {
    expect(runs(finished('Agent review', 'workflow_dispatch', 'success'))).toBe(true);
    expect(runs(finished('Agent review', 'workflow_dispatch', 'failure'))).toBe(true);
  });

  test('a review after CI (workflow_run) still wakes it', () => {
    expect(runs(finished('Agent review', 'workflow_run', 'success'))).toBe(true);
    expect(runs(finished('Agent review', 'workflow_run', 'failure'))).toBe(true);
  });

  test('other workflows are unchanged, scheduled or not', () => {
    expect(runs(finished('Consolidation', 'schedule', 'success'))).toBe(true);
    expect(runs(finished('Production check', 'schedule', 'success'))).toBe(true);
    expect(runs(finished('Developer', 'repository_dispatch', 'success'))).toBe(true);
    expect(runs(finished('Site Agents forwarder', 'issues', 'success'))).toBe(false);
    expect(runs(finished('Site Agents forwarder', 'issues', 'failure'))).toBe(true);
  });

  test('other triggers are unchanged', () => {
    expect(runs({ event_name: 'workflow_dispatch', event: {} })).toBe(true);
    expect(runs({ event_name: 'check_run', event: { check_run: { name: 'Cloudflare Pages' } } })).toBe(true);
    expect(runs({ event_name: 'check_run', event: { check_run: { name: 'Build and test' } } })).toBe(false);
    expect(runs({ event_name: 'issues', event: { action: 'opened', issue: { labels: [] } } })).toBe(true);
    expect(runs({ event_name: 'issues', event: { action: 'opened', issue: { labels: [{ name: 'status' }] } } })).toBe(false);
    expect(runs({ event_name: 'issues', event: { action: 'labeled', label: { name: 'in-progress' }, issue: { labels: [] } } })).toBe(true);
    expect(runs({ event_name: 'issues', event: { action: 'labeled', label: { name: 'role:developer' }, issue: { labels: [] } } })).toBe(false);
    expect(runs({ event_name: 'pull_request_target', event: { action: 'synchronize' } })).toBe(true);
  });
});
