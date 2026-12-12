import { test, expect } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { hostsFrom, roleSlug, summaryText } from '../.github/actions/egress-record/hosts.mjs';

// #1287 (part of #1162, decisions 2, 3 and 8): every job that runs a model
// runs StepSecurity's Harden-Runner as its first step, pinned by a full commit
// SHA at or past v2.16.0 (GHSA-g699-3x6g-wm3g), in audit mode, so it blocks
// nothing and records every host. Near its end the job records those hosts in
// its run summary and an artifact named by Role (.github/actions/egress-record).
// A new model workflow is found by its claude-code-action step and must be
// listed here, so it can't miss the lock.

type Step = { id?: string; name?: string; uses?: string; run?: string; if?: string; with?: Record<string, unknown>; 'continue-on-error'?: boolean };
type Job = { steps: Step[] };
const workflow = (file: string) => parse(readFileSync(`.github/workflows/${file}`, 'utf8')) as { jobs: Record<string, Job> };

/** Every model job, and the Role its hosts are recorded under. */
const MODEL_JOBS: Record<string, string> = {
  'role-developer.yml:work': 'developer',
  'role-content-writer.yml:work': 'content-writer',
  'role-seo-specialist.yml:work': 'seo-specialist',
  'role-harness-developer.yml:work': 'harness-developer',
  'role-coordinator.yml:work': 'coordinator',
  'role-designer.yml:work': 'designer',
  'review.yml:review': 'reviewer',
  'consolidation.yml:work': 'consolidation',
};

/** v2.24.0, the newest tag when #1287 was built (`git ls-remote --tags https://github.com/step-security/harden-runner`). */
const PIN = 'step-security/harden-runner@a0aec960f8e7f7f2a0335a089fb53d28a4bedeab';
const RECORD = 'JagpalSinghKooner/chesamel/.github/actions/egress-record@main';
const isModel = (s: Step) => s.uses?.startsWith('anthropics/claude-code-action@');

const found = readdirSync('.github/workflows')
  .filter((f) => f.endsWith('.yml'))
  .flatMap((file) =>
    Object.entries(workflow(file).jobs)
      .filter(([, job]) => job.steps?.some(isModel))
      .map(([name, job]) => ({ id: `${file}:${name}`, job })),
  );

test('the 8 model jobs are found, and no other job runs a model', () => {
  expect(found.map((j) => j.id).sort()).toEqual(Object.keys(MODEL_JOBS).sort());
});

for (const { id, job } of found) {
  test.describe(id, () => {
    test('runs Harden-Runner first, pinned by a full SHA, in audit mode', () => {
      const first = job.steps[0];
      expect(first.uses).toMatch(/^step-security\/harden-runner@[0-9a-f]{40}$/);
      expect(first.uses).toBe(PIN);
      expect(first.with).toEqual({ 'egress-policy': 'audit' });
      expect(job.steps.filter((s) => s.uses?.startsWith('step-security/harden-runner'))).toHaveLength(1);
    });

    test('records the hosts after the model, whatever happened, named by its Role', () => {
      const at = job.steps.findIndex((s) => s.uses === RECORD);
      expect(at).toBeGreaterThan(job.steps.findIndex(isModel));
      const record = job.steps[at];
      expect(record.if).toBe('always()');
      expect(record['continue-on-error']).toBe(true);
      expect(record.with).toEqual({ role: MODEL_JOBS[id] });
      expect(roleSlug(MODEL_JOBS[id])).toBe(MODEL_JOBS[id]);
    });
  });
}

test('the pin is v2.16.0 or later: never a tag or a branch', () => {
  // The tag is named beside the SHA in every workflow, for a reader.
  for (const { id } of found) {
    const text = readFileSync(`.github/workflows/${id.split(':')[0]}`, 'utf8');
    expect(text).toContain(`uses: ${PIN} # v2.24.0`);
  }
});

test.describe('the hosts in Harden-Runner\'s log', () => {
  const LOG = [
    'Allowed domains:map[]',
    'domain resolved: api.github.com., ip address: 140.82.112.6, TTL: 60',
    'domain resolved: registry.npmjs.org., ip address: 104.16.0.35, TTL: 300',
    'endpoint called ip address:port 140.82.112.6:443, domain: api.github.com., pid: 1234, process: node, status: ',
    'endpoint called ip address:port 140.82.112.6:443, domain: API.github.com., pid: 99, process: git, status: ',
    'endpoint called ip address:port 160.79.104.10:443, domain: , pid: 77, process: claude, status: ',
    'domain resolved: api.github.com., ip address: 140.82.112.7, TTL: 60',
    'some other line',
  ].join('\n');

  test('one entry per host, sorted, with the ports and processes that called it', () => {
    expect(hostsFrom(LOG)).toEqual([
      { host: '160.79.104.10', ports: ['443'], processes: ['claude'] },
      { host: 'api.github.com', ports: ['443'], processes: ['git', 'node'] },
      { host: 'registry.npmjs.org', ports: [], processes: [] },
    ]);
  });

  test('an empty log holds no host', () => {
    expect(hostsFrom('')).toEqual([]);
  });

  test('the summary is a table, naming the artifact', () => {
    const text = summaryText('developer', hostsFrom(LOG), '', '2');
    expect(text).toContain('### Hosts this developer job called (#1287, watch-only)');
    expect(text).toContain('`egress-developer-attempt-2`');
    expect(text).toContain('| api.github.com | 443 | git, node |');
    expect(text).toContain('| registry.npmjs.org | (name looked up only) |  |');
  });

  test("a log that can't be read says so, and an empty one too", () => {
    expect(summaryText('reviewer', null, 'not found')).toContain("Harden-Runner's log couldn't be read: not found.");
    expect(summaryText('reviewer', [])).toContain('holds no host');
  });

  test('a host name can never break the table', () => {
    expect(summaryText('designer', [{ host: 'a|b', ports: ['443'], processes: ['x|y'] }])).toContain('| a b | 443 | x y |');
  });
});
