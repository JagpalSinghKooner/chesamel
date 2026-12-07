import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'yaml';
import { JOBS } from '../.github/agents/apps.ts';
import { ciGreen } from '../.github/agents/review-rules';

// Touched tests (#792): ci.yml's wiring. A pull request runs only the tests
// its changes touch, in shard 1; the full suite runs on every push to main,
// and a red one there opens a ticket. The required checks keep their names.

const text = readFileSync('.github/workflows/ci.yml', 'utf8');
const ci = parse(text) as {
  on: Record<string, unknown>;
  jobs: Record<string, { name: string; if?: string; needs?: string; environment?: string; 'timeout-minutes'?: number; permissions?: Record<string, string>; concurrency?: { group: string; 'cancel-in-progress': boolean }; steps: { name?: string; id?: string; uses?: string; if?: string; run?: string; env?: Record<string, string>; with?: Record<string, unknown> }[] }>;
};
const shard = ci.jobs.shard;
const step = (job: (typeof ci.jobs)[string], name: string) => {
  const s = job.steps.find((x) => x.name === name || x.run === name);
  expect(s, name).toBeDefined();
  return s!;
};

test.describe('the required checks keep their names', () => {
  test('`Build and test` and `URL parity on Preview` are still the two CI checks, and the shards still feed `Build and test`', () => {
    expect(ci.jobs.test.name).toBe('Build and test');
    expect(ci.jobs.test.needs).toBe('shard');
    expect(ci.jobs.test.if).toBe('always()');
    expect(ci.jobs['preview-parity'].name).toBe('URL parity on Preview');
    expect(shard.name).toBe('Test shard ${{ matrix.shard }} of 3');
    const names = Object.values(ci.jobs).map((j) => j.name);
    expect(names.filter((n) => n === 'Build and test')).toHaveLength(1);
    // The Reviewer's gate reads the same names.
    const run = (name: string) => ({ name, status: 'completed', conclusion: 'success' });
    expect(ciGreen([run('Build and test'), run('URL parity on Preview'), run('Cloudflare Pages')])).toBe(true);
  });

  test('a skipped shard (2 and 3 in list mode skip only their steps) still ends green, so `Build and test` passes', () => {
    // The shards themselves always run: no job-level if.
    expect(shard.if).toBeUndefined();
    expect(text).toContain('[ "$SHARDS" = success ]');
  });
});

test.describe('"What to test?"', () => {
  test("main's copy of the rule decides, from git, and anything else means the full suite", () => {
    const checkout = shard.steps[0];
    expect(checkout.uses).toMatch(/^actions\/checkout@/);
    // HEAD^1 of a pull request's merge commit is main.
    expect(checkout.with?.['fetch-depth']).toBe(2);
    const select = step(shard, 'What to test?');
    expect(select.id).toBe('select');
    expect(select.if).toBe("steps.docs.outputs.only != 'true'");
    expect(select.run).toContain('rule=.main-rules/.github/agents/test-selection-check.ts');
    expect(select.run).toContain('if [ "$GITHUB_EVENT_NAME" = pull_request ] && [ -f "$rule" ]; then node "$rule"; else echo "mode=full" >> "$GITHUB_OUTPUT"; fi');
    expect(select.run).toContain('rm -rf .main-rules');
    expect(select.env?.SELECTION_FILE).toBe('${{ runner.temp }}/selected-tests.txt');
    // It needs no token: no API call.
    expect(select.env?.GITHUB_TOKEN).toBeUndefined();
    // The docs-only step keeps .main-rules for it.
    const names = shard.steps.map((s) => s.name);
    expect(names.indexOf('What to test?')).toBe(names.indexOf('Docs only?') + 1);
    expect(step(shard, 'Docs only?').run).not.toContain('rm -rf');
  });

  test('a push to main never reads a rule: always the full suite', () => {
    expect(Object.keys(ci.on).sort()).toEqual(['pull_request', 'push']);
    expect(ci.on.push).toEqual({ branches: ['main'] });
  });
});

test.describe('the shard steps by mode', () => {
  const LIST_SKIPS_2_3 = "(steps.select.outputs.mode != 'list' || matrix.shard == 1)";
  const BROWSER = "(steps.select.outputs.mode != 'list' || (matrix.shard == 1 && steps.select.outputs.browser == 'true'))";
  const SITE_CHECKS = "matrix.shard == 1 && (steps.select.outputs.mode != 'list' || steps.select.outputs.site == 'true')";

  test('npm ci and the tests run in every shard on the full suite, in shard 1 alone on a list', () => {
    expect(step(shard, 'npm ci').if).toContain(LIST_SKIPS_2_3);
    expect(step(shard, "Run this shard's tests").if).toContain(LIST_SKIPS_2_3);
  });

  test('the browser steps run only when the list needs a browser', () => {
    for (const name of ['Playwright version and runner image', 'Restore the browser cache', 'Hand apt the cached packages', 'Install Chromium (up to 3 tries)', 'Keep the downloaded packages', 'Save the browser cache']) {
      expect(step(shard, name).if, name).toContain(BROWSER);
    }
  });

  test('astro check and the Toolkit check run only when the site may have changed', () => {
    expect(step(shard, 'npm run check').if).toContain(SITE_CHECKS);
    expect(step(shard, 'npm run check:toolkit').if).toContain(SITE_CHECKS);
  });

  test('shards 2 and 3 say why they had nothing to run', () => {
    expect(step(shard, 'Touched tests ran in shard 1').if).toBe("steps.select.outputs.mode == 'list' && matrix.shard != 1");
  });

  // The run step's script with a fake npm that prints what it was asked.
  function runStep(env: Record<string, string>, listText: string | null) {
    const dir = mkdtempSync(join(tmpdir(), 'run-step-'));
    try {
      const npm = join(dir, 'npm');
      writeFileSync(npm, '#!/bin/bash\necho "npm $* NO_WEB_SERVER=${NO_WEB_SERVER:-unset}"\n');
      chmodSync(npm, 0o755);
      const node = join(dir, 'node');
      // scripts/test-shard.ts fails, so the full branch takes --shard.
      writeFileSync(node, '#!/bin/bash\nexit 1\n');
      chmodSync(node, 0o755);
      const list = join(dir, 'selected.txt');
      if (listText !== null) writeFileSync(list, listText);
      return execFileSync('bash', ['-e', '-c', step(shard, "Run this shard's tests").run!], {
        env: { PATH: `${dir}:${process.env.PATH}`, RUNNER_TEMP: dir, SELECTION_FILE: list, ...env },
        encoding: 'utf8',
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  test('a list with no site runs only the list, with no web server', () => {
    const out = runStep({ MODE: 'list', NEEDS_SITE: 'false', SHARD: '1' }, 'site-agents-bar.spec.ts\n');
    expect(out).toMatch(/^npm test -- --test-list=.*selected\.txt NO_WEB_SERVER=1$/m);
    expect(out).not.toContain('--shard');
  });

  test('a list with the site runs the list against the built site', () => {
    const out = runStep({ MODE: 'list', NEEDS_SITE: 'true', SHARD: '1' }, 'smoke.spec.ts › / loads without errors\n');
    expect(out).toMatch(/^npm test -- --test-list=.*selected\.txt NO_WEB_SERVER=unset$/m);
  });

  test('an empty list runs nothing, green', () => {
    expect(runStep({ MODE: 'list', NEEDS_SITE: 'false', SHARD: '1' }, '')).toContain('No test is touched');
  });

  test('the full suite (or no mode at all) runs the shard as before', () => {
    for (const MODE of ['full', '']) {
      const out = runStep({ MODE, SHARD: '2' }, null);
      expect(out).toContain('npm test -- --shard=2/3');
    }
  });

  test('playwright.config.ts starts no web server under NO_WEB_SERVER=1', () => {
    const config = readFileSync('playwright.config.ts', 'utf8');
    expect(config).toContain("const NO_WEB_SERVER = process.env.NO_WEB_SERVER === '1';");
    expect(config).toContain('webServer: BASE_URL || NO_WEB_SERVER');
    expect(config).toContain('if (!BASE_URL && !NO_WEB_SERVER && process.env.TEST_WORKER_INDEX === undefined) {');
  });
});

test.describe('the full suite on main, and its ticket when red', () => {
  // Its own workflow: ci.yml runs a pull request's own code and holds no secret (#791).
  const wf = parse(readFileSync('.github/workflows/main-red.yml', 'utf8')) as typeof ci & { permissions?: Record<string, string> };
  const red = wf.jobs['main-red'];

  test('ci.yml itself holds no secret and no ticket job', () => {
    expect(text).not.toMatch(/secrets\./);
    expect(ci.jobs['main-red']).toBeUndefined();
  });

  test("runs only after CI's push run on main finished red, one at a time, never for a pull request", () => {
    expect(wf.on).toEqual({ workflow_run: { workflows: ['CI'], types: ['completed'], branches: ['main'] } });
    expect(wf.permissions).toEqual({});
    expect(red.if).toBe("github.event.workflow_run.event == 'push' && github.event.workflow_run.head_branch == 'main' && github.event.workflow_run.conclusion == 'failure'");
    expect(red.environment).toBe('agents');
    expect(red.concurrency).toEqual({ group: 'main-red', 'cancel-in-progress': false });
    expect(red['timeout-minutes']).toBeGreaterThanOrEqual(70);
  });

  test('reads the failing tests of that CI run with the job token, then opens the ticket as chesamel-bot', () => {
    expect(red.permissions).toEqual({ actions: 'read', checks: 'read', contents: 'read' });
    const read = step(red, 'Read the failing tests');
    expect(read.env).toMatchObject({ GH_TOKEN: '${{ github.token }}', CI_RUN_ID: '${{ github.event.workflow_run.id }}', CI_RUN_ATTEMPT: '${{ github.event.workflow_run.run_attempt }}' });
    expect(read.run).toContain('actions/runs/$CI_RUN_ID/attempts/$CI_RUN_ATTEMPT/jobs');
    expect(read.run).toContain('startswith("Test shard")');
    expect(read.run).toContain('check-runs/$id/annotations');
    expect(JOBS['main-red.yml:main-red']).toBe('bot');
    const open = step(red, 'Open or update the main-red ticket');
    expect(open.run).toBe('node .github/agents/main-red.ts');
    expect(open.env).toMatchObject({
      GITHUB_TOKEN: '${{ steps.token.outputs.token }}',
      SHA: '${{ github.event.workflow_run.head_sha }}',
      RUN_URL: '${{ github.event.workflow_run.html_url }}',
      FAILURES_FILE: 'failed-jobs.json',
    });
    const mint = red.steps.find((s) => s.id === 'token')!;
    expect(mint.with).toMatchObject({ 'permission-issues': 'write', 'permission-contents': 'read', 'permission-pull-requests': 'read' });
    // main's code, checked out before the read, so it never cleans away failed-jobs.json.
    const at = (f: (x: (typeof red.steps)[number]) => boolean) => red.steps.findIndex(f);
    const checkout = at((x) => !!x.uses?.startsWith('actions/checkout@'));
    expect(red.steps[checkout].with).toMatchObject({ ref: 'main', 'persist-credentials': false });
    expect(at((x) => x.name === 'Read the failing tests')).toBeGreaterThan(checkout);
  });

  test('no rollback', () => {
    expect(JSON.stringify(red)).not.toMatch(/rollback|CLOUDFLARE/i);
  });
});

test("the shard step never sets SITE, which Astro reads as the site's own URL (#792)", () => {
  const yml = readFileSync('.github/workflows/ci.yml', 'utf8');
  expect(yml).not.toMatch(/^\s+SITE:/m);
});
