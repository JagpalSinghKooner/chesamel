import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { pushJobStopped } from '../.github/agents/report-rules';

// #652: a failed push job leaves one stop comment, its own. The Harness
// Developer's first; every builder Role's since #1161 gave each a push job.

test('the Report job skips its no-pull-request stop only when the push job failed', () => {
  expect(pushJobStopped('failure')).toBe(true);
  for (const r of ['success', 'skipped', 'cancelled', '', undefined]) expect(pushJobStopped(r)).toBe(false);
});

for (const f of ['role-harness-developer.yml', 'role-developer.yml', 'role-content-writer.yml', 'role-seo-specialist.yml']) {
  test(`${f} passes the push job’s result to the Report job`, () => {
    const wf = parse(readFileSync(`.github/workflows/${f}`, 'utf8'));
    expect(wf.jobs.report.needs).toEqual(['work', 'push']);
    const closeout = wf.jobs.report.steps.find((s: { id?: string }) => s.id === 'closeout');
    expect(closeout.env.PUSH_RESULT).toBe('${{ needs.push.result }}');
    // The push job keeps its own stop comment and label.
    const failed = wf.jobs.push.steps.find((s: { if?: string }) => s.if === 'failure()');
    expect(failed.run).toContain('--add-label needs-human');
    expect(failed.run).toContain('gh issue comment');
  });
}

test('report.ts frees the slot without a second comment when the push job failed', () => {
  const src = readFileSync('.github/agents/report.ts', 'utf8');
  const at = src.indexOf('pushJobStopped(process.env.PUSH_RESULT)');
  expect(at).toBeGreaterThan(-1);
  // The skip comes before the "ended without a pull request" stop, and posts no comment.
  expect(at).toBeLessThan(src.indexOf('ended without a pull request'));
  const branch = src.slice(at, src.indexOf('\n  }\n', at));
  expect(branch).toContain('freeSlot(');
  expect(branch).toContain('NEEDS_HUMAN');
  expect(branch).not.toContain('/comments');
  expect(branch).not.toContain('stop(');
});
