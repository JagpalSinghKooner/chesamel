import { test, expect } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';

// #1166 (ADR-0019 decision 11): the incident runbook the Project Manager
// follows from a phone. Its acceptance: every secret and App in the system
// has a revoke step, and AGENTS.md links it. These tests keep that true when
// a workflow later names a new secret or a new App lands.

const RUNBOOK = 'docs/agents/incident.md';
const runbook = () => readFileSync(RUNBOOK, 'utf8');

/** The six GitHub Apps (ADR-0012, #863, #1131; `.github/agents/apps.ts`). */
const APPS = ['chesamel-bot', 'chesamel-ops', 'chesamel-reader', 'chesamel-maintainer', 'chesamel-slack', 'chesamel-records'];

/** Every `secrets.<NAME>` any workflow reads. */
function workflowSecrets(): string[] {
  const dir = '.github/workflows';
  const names = new Set<string>();
  for (const f of readdirSync(dir).filter((f) => /\.ya?ml$/.test(f))) {
    for (const m of readFileSync(`${dir}/${f}`, 'utf8').matchAll(/secrets\.([A-Z0-9_]+)/g)) names.add(m[1]);
  }
  return [...names].sort();
}

/** The "Every key and where to revoke it" table's rows, by their first cell. */
function keyRows(): string[] {
  const text = runbook();
  const start = text.indexOf('## Every key and where to revoke it');
  expect(start, 'the runbook has its key table').toBeGreaterThan(-1);
  const end = text.indexOf('\n## ', start + 1);
  return text
    .slice(start, end < 0 ? undefined : end)
    .split('\n')
    .filter((l) => l.startsWith('| ') && !l.startsWith('| Key ') && !l.startsWith('| ---'));
}

test('every secret a workflow reads has a row in the runbook, with a revoke step', () => {
  const rows = keyRows();
  const secrets = workflowSecrets();
  expect(secrets.length, 'the workflows read secrets').toBeGreaterThan(0);
  for (const name of secrets) {
    const row = rows.find((r) => r.includes(`\`${name}\``));
    expect(row, `${name} has a row in ${RUNBOOK}'s key table`).toBeTruthy();
    expect(row!.split('|').filter((c) => c.trim()).length, `${name}'s row names where it lives and how to revoke it`).toBeGreaterThanOrEqual(3);
  }
});

test('each of the six Apps has a suspend step and a key row', () => {
  const text = runbook();
  const rows = keyRows();
  for (const app of APPS) {
    expect(text, `${app} is suspended in the runbook`).toMatch(new RegExp(`Suspend[^\\n]*\`${app}\``));
    expect(rows.some((r) => r.includes(`\`${app}\``)), `${app}'s key has a row`).toBe(true);
  }
});

test('the apps.ts map names no App the runbook misses', () => {
  const apps = readFileSync('.github/agents/apps.ts', 'utf8');
  const named = new Set([...apps.matchAll(/chesamel-[a-z]+(?=\[bot\]|'|`)/g)].map((m) => m[0]));
  for (const app of named) expect(APPS, `${app} from apps.ts`).toContain(app);
});

test('every step says whether it works from a phone', () => {
  const steps = runbook().split('\n').filter((l) => /^\d+\. /.test(l));
  expect(steps.length).toBeGreaterThanOrEqual(10);
  for (const s of steps) expect(s, s).toMatch(/\*\*(Phone|Laptop)\*\*/);
});

test('AGENTS.md links the runbook', () => {
  expect(readFileSync('AGENTS.md', 'utf8')).toContain(`(${RUNBOOK})`);
});
