import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { parse } from 'yaml';
import { autoMergePlan, CRON_MARKER, cronComment, cronLines } from '../.github/agents/harness-push-rules';

// #653: the Harness Developer's push job turns on auto-merge (squash) for the
// pull request it opens or pushes to, with chesamel-maintainer's token, so the
// Project Manager's approval alone merges it. Never when its diff adds, changes
// or removes a `cron:` line (#294: the Project Manager merges that by hand), and
// never on a blocked run (#247: needs-human on the ticket or its pull request,
// or labels that can't be read).

const clean = { pr: 700, ticket: 653, prLabels: ['agent-pr'], ticketLabels: ['role:harness-developer', 'in-progress'], diff: '' };

test('auto-merge plan: a clean run with no cron line turns it on', () => {
  expect(autoMergePlan(clean)).toEqual({ on: true });
});

test('auto-merge plan: needs-human on the ticket or the pull request keeps it off (#247)', () => {
  for (const r of [autoMergePlan({ ...clean, prLabels: ['agent-pr', 'needs-human'] }), autoMergePlan({ ...clean, ticketLabels: ['needs-human'] })]) {
    expect(r.on).toBe(false);
    expect(r).toMatchObject({ why: expect.stringContaining('needs-human') });
    expect(r).not.toHaveProperty('cron');
  }
  // Only the exact label counts.
  expect(autoMergePlan({ ...clean, prLabels: ['agent-pr', 'not-needs-human-yet'] })).toEqual({ on: true });
});

test("auto-merge plan: labels or a diff that can't be read keep it off", () => {
  expect(autoMergePlan({ ...clean, prLabels: null })).toMatchObject({ on: false, why: expect.stringContaining("couldn't be read") });
  expect(autoMergePlan({ ...clean, ticketLabels: null })).toMatchObject({ on: false, why: expect.stringContaining("couldn't be read") });
  expect(autoMergePlan({ ...clean, diff: null })).toMatchObject({ on: false, why: expect.stringContaining("couldn't be read") });
});

const diffOf = (...lines: string[]) =>
  ['diff --git a/.github/workflows/x.yml b/.github/workflows/x.yml', '--- a/.github/workflows/x.yml', '+++ b/.github/workflows/x.yml', '@@ -3 +3 @@', ...lines].join('\n');

test('auto-merge plan: a cron line added, changed or removed keeps it off and names the lines (#294)', () => {
  for (const diff of [
    diffOf("+    - cron: '7 6 * * *'"),
    diffOf("-    - cron: '7 6 * * *'", "+    - cron: '9 6 * * *'"),
    diffOf("-    - cron: '*/15 * * * *'"),
    diffOf('+  - cron: "0 0 * * 1"'),
    diffOf("+    cron: '0 0 * * *'"),
  ]) {
    const r = autoMergePlan({ ...clean, diff });
    expect(r.on, diff).toBe(false);
    expect(r).toMatchObject({ cron: cronLines(diff) });
    expect(cronLines(diff).length).toBeGreaterThan(0);
  }
  // The cron rule wins over a blocked run too, so its comment is still posted.
  expect(autoMergePlan({ ...clean, prLabels: null, diff: diffOf("+    - cron: '7 6 * * *'") })).toMatchObject({ on: false, cron: ["+    - cron: '7 6 * * *'"] });
});

test('cron lines: only added or removed YAML cron keys, never context, headers or a mention in prose', () => {
  expect(cronLines(diffOf("     - cron: '7 6 * * *'"))).toEqual([]); // context line, unchanged
  expect(cronLines(diffOf('+the cron: line rule (#294)', "+  // a `cron:` line", '+crontab: x', '+  my-cron: x'))).toEqual([]);
  expect(cronLines(['--- a/cron: x', '+++ b/cron: x'].join('\n'))).toEqual([]);
  expect(cronLines(diffOf("+    - cron: '7 6 * * *'", '+name: X'))).toEqual(["+    - cron: '7 6 * * *'"]);
});

test('cron lines: read from a real git diff of the branch against main', () => {
  const root = mkdtempSync(join(tmpdir(), 'harness-auto-merge-'));
  try {
    const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });
    const write = (file: string, text: string) => {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      writeFileSync(join(root, file), text);
      git('add', '-A');
      git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', file);
    };
    git('init', '-q', '-b', 'main');
    write('.github/workflows/x.yml', "on:\n  schedule:\n    - cron: '7 6 * * *'\n  workflow_dispatch:\n");
    git('checkout', '-qb', '653-x');
    write('.github/workflows/x.yml', "on:\n  schedule:\n    - cron: '9 6 * * *'\n  workflow_dispatch:\n");
    expect(cronLines(git('diff', '--unified=0', 'main...653-x'))).toEqual(["-    - cron: '7 6 * * *'", "+    - cron: '9 6 * * *'"]);
    git('checkout', '-qb', '653-y', 'main');
    write('.github/workflows/x.yml', "on:\n  schedule:\n    - cron: '7 6 * * *'\n  workflow_dispatch:\n  push:\n");
    expect(cronLines(git('diff', '--unified=0', 'main...653-y'))).toEqual([]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('the cron comment: marked, @mentions the Project Manager, says it is merged by hand and quotes the lines', () => {
  const c = cronComment(700, ["+    - cron: '9 6 * * *'"]);
  expect(c.startsWith(CRON_MARKER)).toBe(true);
  expect(c).toContain('@JagpalSinghKooner');
  expect(c).toContain('#700');
  expect(c).toContain('by hand');
  expect(c).toContain('#294');
  expect(c).toContain("+    - cron: '9 6 * * *'");
  // A long list is cut, never the whole diff.
  const many = Array.from({ length: 30 }, (_, i) => `+    - cron: '${i} 6 * * *'`);
  expect(cronComment(700, many)).not.toContain("'29 6");
  expect(cronComment(700, many)).toContain('and 20 more');
});

test('the push job turns on auto-merge after the push, with the maintainer token, and never fails the job', () => {
  const wf = parse(readFileSync('.github/workflows/role-harness-developer.yml', 'utf8'));
  const steps = wf.jobs.push.steps as { id?: string; name?: string; if?: string; run?: string; env?: Record<string, string>; with?: Record<string, string>; 'continue-on-error'?: boolean }[];
  const at = (pred: (s: (typeof steps)[number]) => boolean) => steps.findIndex(pred);
  const auto = at((s) => s.run === 'node .github/agents/harness-push.ts auto-merge');
  expect(auto).toBeGreaterThan(-1);
  const step = steps[auto];
  // Every mode: the pull request it opens (build) or pushes to (fix, rebase).
  expect(step.if).toBe("steps.gate.outputs.ok == 'true' && steps.workflows.outputs.ok == 'true'");
  expect(step['continue-on-error']).toBe(true);
  expect(step.env).toMatchObject({
    GITHUB_TOKEN: '${{ steps.token.outputs.token }}',
    MAINTAINER_TOKEN: '${{ steps.maintainer.outputs.token }}',
    TICKET: '${{ inputs.ticket }}',
    BRANCH: '${{ needs.work.outputs.branch }}',
  });
  expect(auto).toBeGreaterThan(at((s) => s.run === 'node .github/agents/builder-push.ts push'));
  // #1161: after the run's pull request, stop label and comment, so a stop it asked for keeps auto-merge off.
  expect(auto).toBeGreaterThan(at((s) => s.run === 'node .github/agents/builder-push.ts outbox'));
  // Before the stop step, so a failure here can never read as a failed push.
  expect(auto).toBeLessThan(at((s) => s.if === 'failure()'));
  // chesamel-maintainer's token may now turn on auto-merge: Pull requests write.
  const maintainer = steps.find((s) => s.id === 'maintainer')!;
  expect(maintainer.with!['permission-pull-requests']).toBe('write');
});
