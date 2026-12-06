import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';

// #447, #435's workflow part: the Report job can read the work job's log
// (decision 3), and the forwarder can comment with its own token (decisions 6 and 7).

const wf = (name: string) => parse(readFileSync(`.github/workflows/${name}`, 'utf8'));

for (const role of ['role-developer.yml', 'role-content-writer.yml', 'role-seo-specialist.yml', 'role-harness-developer.yml']) {
  test(`${role}: report.ts gets the job's own token, which may read the work job's log`, () => {
    const report = wf(role).jobs.report;
    expect(report.permissions).toEqual({ actions: 'read' });
    const closeout = report.steps.find((s: { id?: string }) => s.id === 'closeout');
    expect(closeout.run).toBe('node .github/agents/report.ts');
    expect(closeout.env.JOB_TOKEN).toBe('${{ github.token }}');
    // The bot's token stays the one report.ts posts with.
    expect(closeout.env.GITHUB_TOKEN).toBe('${{ steps.token.outputs.token }}');
  });
}

test("forwarder.yml: issues write for the comment, and still no secret", () => {
  const raw = readFileSync('.github/workflows/forwarder.yml', 'utf8');
  const forward = wf('forwarder.yml').jobs.forward;
  expect(forward.permissions).toEqual({ contents: 'write', issues: 'write' });
  expect(forward.environment).toBeUndefined();
  expect(raw).not.toMatch(/secrets\.|create-github-app-token/);
  const run = forward.steps.find((s: { run?: string }) => s.run === 'node .github/agents/forward.ts');
  expect(run.env.GITHUB_TOKEN).toBe('${{ github.token }}');
});
