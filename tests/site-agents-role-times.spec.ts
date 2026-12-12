import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'yaml';

// #806 (follow-up from #790): every Role workflow's "How long the work ran"
// counts from the times its work job records, as review.yml's verdict does,
// instead of reading the jobs API on the Actions job token, whose 1,000 calls
// an hour kept close-out jobs waiting.

type Step = { id?: string; name?: string; uses?: string; run?: string; if?: string; env?: Record<string, string> };
type Job = { name?: string; outputs?: Record<string, string>; steps: Step[] };
const workflow = (file: string) => parse(readFileSync(`.github/workflows/${file}`, 'utf8')) as { jobs: Record<string, Job> };

// Each Role workflow and the job that reads the work job's time cap.
const ROLES: [file: string, closeout: string][] = [
  ['role-developer.yml', 'report'],
  ['role-content-writer.yml', 'report'],
  ['role-seo-specialist.yml', 'report'],
  ['role-harness-developer.yml', 'report'],
  ['role-designer.yml', 'apply'],
  ['role-coordinator.yml', 'apply'],
];

const STAMP = 'echo "at=$(date +%s)" >> "$GITHUB_OUTPUT"';
const verdictTime = workflow('review.yml').jobs.verdict.steps.find((s) => s.id === 'time')!;

for (const [file, closeout] of ROLES) {
  test.describe(file, () => {
    const jobs = workflow(file).jobs;
    const work = jobs.work;
    const time = jobs[closeout].steps.find((s) => s.id === 'time')!;

    test('the work job records when it started, first, and when it ended, just before the closing API budget step', () => {
      // #1287: Harden-Runner comes first in every model job (site-agents-harden-runner.spec.ts).
      expect(work.steps[0].uses).toMatch(/^step-security\/harden-runner@/);
      // #1161: a builder's work job reads with the job token's gh, so #586's wait comes next, then the stamp.
      const first = work.steps[1].uses?.includes('/gh-api-limit') ? 2 : 1;
      expect(work.steps[first]).toMatchObject({ id: 'started', run: STAMP });
      // The API budget's closing step (#433) stays last, in a job that mints a token; a builder's mints none since #1161.
      if (work.steps.some((s) => s.uses?.startsWith('actions/create-github-app-token'))) {
        expect(work.steps.at(-1)?.name).toBe('API budget at the end (#433)');
        expect(work.steps.at(-2)).toMatchObject({ id: 'ended', if: 'always()', run: STAMP });
      } else expect(work.steps.at(-1)).toMatchObject({ id: 'ended', if: 'always()', run: STAMP });
      expect(work.outputs).toMatchObject({ started: '${{ steps.started.outputs.at }}', ended: '${{ steps.ended.outputs.at }}' });
    });

    test(`"How long the work ran" in ${closeout} uses no token and no gh, only the work job's times`, () => {
      expect(time.name).toBe('How long the work ran');
      expect(JSON.stringify(time)).not.toMatch(/github\.token|GH_TOKEN|gh api/);
      expect(time.env).toEqual({ STARTED: '${{ needs.work.outputs.started }}', ENDED: '${{ needs.work.outputs.ended }}' });
      // The same arithmetic as the verdict's, tested in site-agents-review-speed.spec.ts.
      expect(time.run).toBe(verdictTime.run);
      expect(jobs[closeout].steps.find((s) => s.id === 'closeout')?.env?.MINUTES).toBe('${{ steps.time.outputs.minutes }}');
    });

    test('nothing in the workflow reads the jobs API for a run time', () => {
      expect(readFileSync(`.github/workflows/${file}`, 'utf8')).not.toContain('/actions/runs/$GITHUB_RUN_ID/jobs');
    });
  });
}

// #853 (follow-up from #806): Consolidation's Apply job counts the Consolidate
// job's own recorded times the same way, so it runs no gh on the job token.
test.describe('consolidation.yml', () => {
  const text = readFileSync('.github/workflows/consolidation.yml', 'utf8');
  const jobs = workflow('consolidation.yml').jobs;
  const work = jobs.work;
  const apply = jobs.apply;
  const time = apply.steps.find((s) => s.id === 'time')!;

  test('the Consolidate job records when it started, first, and when it ended, just before the closing API budget step', () => {
    expect(work.name).toBe('Consolidate');
    // #1287: after Harden-Runner, first in every model job.
    expect(work.steps[0].uses).toMatch(/^step-security\/harden-runner@/);
    expect(work.steps[1]).toMatchObject({ id: 'started', run: STAMP });
    expect(work.steps.at(-1)?.name).toBe('API budget at the end (#433)');
    expect(work.steps.at(-2)).toMatchObject({ id: 'ended', if: 'always()', run: STAMP });
    expect(work.outputs).toMatchObject({ started: '${{ steps.started.outputs.at }}', ended: '${{ steps.ended.outputs.at }}' });
  });

  test('"How long the work ran" in Apply uses no token and no gh, only the Consolidate job\'s times', () => {
    expect(time.name).toBe('How long the work ran');
    expect(JSON.stringify(time)).not.toMatch(/github\.token|GH_TOKEN|gh api/);
    expect(time.env).toEqual({ STARTED: '${{ needs.work.outputs.started }}', ENDED: '${{ needs.work.outputs.ended }}' });
    expect(time.run).toBe(verdictTime.run);
    expect(apply.steps.find((s) => s.id === 'lesson')?.env?.MINUTES).toBe('${{ steps.time.outputs.minutes }}');
  });

  test('Apply runs no gh on the job token, so it needs no API-limit wrapper', () => {
    expect(JSON.stringify(apply)).not.toMatch(/github\.token|gh-api-limit/);
    expect(text).not.toContain('/actions/runs/$GITHUB_RUN_ID/jobs');
  });
});

test.describe('the minutes', () => {
  const run = workflow('role-developer.yml').jobs.report.steps.find((s) => s.id === 'time')!.run!;

  function minutes(env: Record<string, string>): string {
    const dir = mkdtempSync(join(tmpdir(), 'role-minutes-'));
    try {
      const out = join(dir, 'output');
      writeFileSync(out, '');
      const r = spawnSync('bash', ['-e', '-c', run], { encoding: 'utf8', env: { PATH: process.env.PATH, GITHUB_OUTPUT: out, ...env } });
      expect(r.status, r.stderr).toBe(0);
      return readFileSync(out, 'utf8');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  test('from start to end, rounded down', () => {
    expect(minutes({ STARTED: '1000', ENDED: String(1000 + 119 * 60 + 59) })).toBe('minutes=119\n');
  });

  test('a work job stopped by its time cap has no end: it ran until now, so the cap is named', () => {
    const now = Math.floor(Date.now() / 1000);
    expect(minutes({ STARTED: String(now - 120 * 60 - 5), ENDED: '' })).toBe('minutes=120\n');
  });

  test('a work job that never started (or nonsense) is 0, as a failed read was', () => {
    expect(minutes({ STARTED: '', ENDED: '' })).toBe('minutes=0\n');
    expect(minutes({ STARTED: 'x', ENDED: '2000' })).toBe('minutes=0\n');
    expect(minutes({ STARTED: '3000', ENDED: '2000' })).toBe('minutes=0\n');
  });
});
