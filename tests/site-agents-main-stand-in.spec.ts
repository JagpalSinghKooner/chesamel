import { test, expect } from '@playwright/test';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { JOBS } from '../.github/agents/apps.ts';
import { CHECK_JOB, PAGES_STEP, STAND_IN_STEP, pagesChecked, realDeploy, type Job } from '../.github/agents/production-rules.ts';
import { CLOUDFLARE_PAGES } from '../.github/agents/preview-retry.ts';

// #1089: an engine-only merge to main gets chesamel-bot's stand-in green
// `Cloudflare Pages`, as #1063 gives an engine-only pull request, so the
// production check and the Coordinator's `preview` job never wait for a
// deploy Cloudflare's watch paths skip. One describe per Settled decision.

const yml = (name: string) => readFileSync(`.github/workflows/${name}`, 'utf8');
function job(file: string, name: string) {
  const text = yml(file);
  const at = text.indexOf(`\n  ${name}:\n`);
  expect(at, `${file} has a ${name} job`).toBeGreaterThan(-1);
  const next = text.slice(at + 1).search(/\n {2}[a-z-]+:\n/);
  return next < 0 ? text.slice(at) : text.slice(at, at + 1 + next);
}
const steps = (block: string) => block.split(/\n {6}- /).slice(1);
const step = (block: string, name: string) => steps(block).find((s) => s.startsWith(`name: ${name}\n`)) ?? '';
const sha = (c: string) => c.repeat(40);

interface Route {
  match: string;
  method?: string;
  status?: number;
  body?: unknown;
}

/** A script run for real with fetch() stubbed, as tests/site-agents-preview-website-only.spec.ts does. */
function run(script: string, env: Record<string, string>, routes: Route[]) {
  const dir = mkdtempSync(join(tmpdir(), 'main-stand-in-'));
  try {
    const log = join(dir, 'calls.log');
    const summary = join(dir, 'summary.md');
    const output = join(dir, 'output');
    for (const f of [log, summary, output]) writeFileSync(f, '');
    const stub = join(dir, 'stub.mjs');
    writeFileSync(
      stub,
      `import { appendFileSync } from 'node:fs';
const routes = ${JSON.stringify(routes)};
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url);
  const method = init.method ?? 'GET';
  const path = url.pathname.replace('/repos/owner/repo', '');
  appendFileSync(${JSON.stringify(log)}, JSON.stringify({ method, path: path + url.search, body: typeof init.body === 'string' ? init.body : '' }) + '\\n');
  const r = routes.find((r) => (r.method ?? 'GET') === method && (path + url.search).startsWith(r.match)) ?? { body: method === 'GET' ? [] : {} };
  const status = r.status ?? 200;
  return new Response(status === 204 ? null : JSON.stringify(r.body ?? {}), { status, headers: { 'content-type': 'application/json' } });
};
`,
    );
    const cwd = join(dir, 'cwd');
    mkdirSync(cwd);
    const res = spawnSync(process.execPath, ['--import', pathToFileURL(stub).href, resolve(script)], {
      cwd,
      env: { PATH: process.env.PATH ?? '', GITHUB_REPOSITORY: 'owner/repo', GITHUB_TOKEN: 'gh-token', GITHUB_STEP_SUMMARY: summary, GITHUB_OUTPUT: output, ...env },
      encoding: 'utf8',
    });
    const calls = readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l) as { method: string; path: string; body: string });
    const outFile = join(cwd, env.ROLLBACK_FILE ?? 'none');
    let file = '';
    try {
      file = readFileSync(outFile, 'utf8');
    } catch {
      file = '';
    }
    return { status: res.status, out: `${res.stdout}${res.stderr}`, calls, summary: readFileSync(summary, 'utf8'), output: readFileSync(output, 'utf8'), file };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test.describe("1. An engine-only push to main gets chesamel-bot's green `Cloudflare Pages`", () => {
  test('preview-check.ts with MAIN_SHA decides from the commit against its first parent, and any doubt needs a deploy', () => {
    const dir = mkdtempSync(join(tmpdir(), 'main-check-'));
    try {
      const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8' }).trim();
      const write = (path: string, text: string) => {
        mkdirSync(dirname(join(dir, path)), { recursive: true });
        writeFileSync(join(dir, path), text);
      };
      const check = (main: string) => {
        const output = join(dir, '..', `out-main-${main.slice(0, 7)}`);
        writeFileSync(output, '');
        const r = spawnSync(process.execPath, [resolve('.github/agents/preview-check.ts')], { cwd: dir, env: { PATH: process.env.PATH ?? '', MAIN_SHA: main, GITHUB_OUTPUT: output }, encoding: 'utf8' });
        const out = readFileSync(output, 'utf8');
        rmSync(output, { force: true });
        expect(r.status, r.stderr).toBe(0);
        return out;
      };
      const commit = (path: string, text: string) => {
        write(path, text);
        git('add', '.');
        git('commit', '-qm', path);
        return git('rev-parse', 'HEAD');
      };
      git('init', '-q', '-b', 'main');
      const root = commit('docs/a.md', 'a');
      // A root commit has no first parent: a deploy, when unsure.
      expect(check(root)).toBe('needed=true\n');
      commit('src/pages/index.astro', 'a');
      const engine = commit('.github/agents/x.ts', 'a');
      expect(check(engine)).toBe('needed=false\n');
      const site = commit('src/pages/index.astro', 'b');
      expect(check(site)).toBe('needed=true\n');
      // MAIN_SHA isn't the checkout's HEAD: a deploy.
      expect(check(engine)).toBe('needed=true\n');
      expect(check(sha('f'))).toBe('needed=true\n');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("pages-check.ts posts the stand-in on a main commit, saying it is no deploy", () => {
    const r = run('.github/agents/pages-check.ts', { PR: 'main', SHA: sha('1') }, [{ method: 'POST', match: '/check-runs', status: 201, body: {} }]);
    expect(r.status, r.out).toBe(0);
    const posted = r.calls.filter((c) => c.method === 'POST');
    expect(posted).toHaveLength(1);
    const body = JSON.parse(posted[0].body);
    expect(body).toMatchObject({ name: CLOUDFLARE_PAGES, head_sha: sha('1'), status: 'completed', conclusion: 'success', output: { title: 'No deploy needed' } });
    expect(body.output.summary).toContain('#1089');
    expect(body.output.summary).toContain('production');
    // Anything else still refuses.
    expect(run('.github/agents/pages-check.ts', { PR: 'feature', SHA: sha('1') }, []).status).not.toBe(0);
  });

  test('main-pages.yml: on a push to main, a no-secret job decides, and only then chesamel-bot posts', () => {
    const text = yml('main-pages.yml');
    expect(text).toMatch(/\non:\n {2}push:\n {4}branches: \[main\]\n\n/);
    expect(text).toContain('\npermissions: {}\n');
    const decide = job('main-pages.yml', 'decide');
    expect(decide).not.toMatch(/secrets\.|environment:|create-github-app-token|: write/);
    expect(decide).toContain('fetch-depth: 2');
    expect(decide).toContain('needed: ${{ steps.need.outputs.needed }}');
    const need = step(decide, 'Website changed?');
    expect(need).toContain('id: need');
    expect(need).toContain('MAIN_SHA: ${{ github.sha }}');
    expect(need).toContain('run: node .github/agents/preview-check.ts');

    const pages = job('main-pages.yml', 'pages');
    expect(pages).toContain('needs: decide');
    expect(pages).toContain("if: needs.decide.outputs.needed == 'false'");
    expect(pages).toContain('environment: agents');
    expect(pages).toContain('permission-checks: write');
    expect(pages).toContain('PR: main');
    expect(pages).toContain('SHA: ${{ github.sha }}');
    expect(pages).toContain('run: node .github/agents/pages-check.ts');
    expect(pages).not.toMatch(/npm (ci|install)|npx |permission-actions/);
    expect(JOBS['main-pages.yml:pages']).toBe('bot');
  });
});

test.describe("2. A main commit that changes the website is Cloudflare's alone", () => {
  test('the stand-in job never runs unless the rule said no deploy is needed', () => {
    // preview-check.ts writes needed=true on any doubt, and the job asks for 'false' exactly.
    expect(job('main-pages.yml', 'pages')).toMatch(/^ {4}if: needs\.decide\.outputs\.needed == 'false'$/m);
  });
});

test.describe('3. A stand-in never counts as a deploy for the rollback', () => {
  const wait = (standIn: boolean) => [
    { name: "Wait for main's Cloudflare Pages deploy", conclusion: 'success' },
    { name: STAND_IN_STEP, conclusion: standIn ? 'success' : 'skipped' },
    { name: PAGES_STEP, conclusion: 'success' },
  ];
  const REAL: Job[] = [{ name: CHECK_JOB, conclusion: 'success', steps: wait(false) }];
  const STAND_IN: Job[] = [{ name: CHECK_JOB, conclusion: 'success', steps: wait(true) }];

  test('realDeploy: a run that loaded the pages on its own deploy; pagesChecked still counts a stand-in, for the hold', () => {
    expect(realDeploy(REAL)).toBe(true);
    expect(realDeploy(STAND_IN)).toBe(false);
    expect(pagesChecked(STAND_IN)).toBe(true);
    expect(realDeploy([{ name: CHECK_JOB, conclusion: 'success', steps: [{ name: PAGES_STEP, conclusion: 'skipped' }] }])).toBe(false);
  });

  test("production-check.yml's wait marks a green stand-in, prefers a green check, and names the step realDeploy reads", () => {
    const check = job('production-check.yml', 'check');
    const deploy = step(check, "Wait for main's Cloudflare Pages deploy");
    // #1102: past a skipped check too (tests/site-agents-pages-skipped.spec.ts runs it).
    expect(deploy).toContain('map(select(.conclusion == "success"))[0] // map(select(.conclusion != "skipped"))[0] // {}');
    expect(deploy).toContain('.app.slug');
    expect(deploy).toContain('chesamel-bot');
    expect(deploy).toContain('echo "standin=true" >> "$GITHUB_OUTPUT"');
    expect(step(check, STAND_IN_STEP)).toContain("if: steps.deploy.outputs.standin == 'true'");
    // Its page step still runs, so a stand-in's check lifts the hold as any other.
    expect(step(check, PAGES_STEP)).not.toContain('standin');
  });

  test("production-rollback.ts skips a stand-in run and rolls back to the real deploy behind it", () => {
    const CF = '/client/v4/accounts/acct/pages/projects/proj';
    const runs = [
      { id: 3, head_sha: sha('3'), conclusion: 'success', event: 'push', created_at: '2026-12-09T03:00:00Z' },
      { id: 2, head_sha: sha('2'), conclusion: 'success', event: 'push', created_at: '2026-12-09T02:00:00Z' },
    ];
    const r = run(
      '.github/agents/production-rollback.ts',
      { SHA: sha('9'), ROLLBACK_FILE: 'rollback.json', GITHUB_EVENT_NAME: 'push', CLOUDFLARE_API_TOKEN: 'cf', CLOUDFLARE_ACCOUNT_ID: 'acct', CLOUDFLARE_PAGES_PROJECT: 'proj' },
      [
        { match: '/actions/workflows/production-check.yml/runs', body: { workflow_runs: runs } },
        { match: '/actions/runs/3/jobs', body: { jobs: STAND_IN } },
        { match: '/actions/runs/2/jobs', body: { jobs: REAL } },
        {
          match: `${CF}/deployments`,
          body: {
            success: true,
            result: [{ id: 'dep2', short_id: 'd2', environment: 'production', created_on: '2026-12-09T02:00:00Z', deployment_trigger: { metadata: { commit_hash: sha('2') } }, latest_stage: { name: 'deploy', status: 'success' } }],
          },
        },
        { match: CF, body: { success: true, result: { canonical_deployment: { id: 'dep2' } } } },
      ],
    );
    expect(r.status, r.out).toBe(0);
    const result = JSON.parse(r.file);
    expect(result.goodSha).toBe(sha('2'));
    expect(result.reason).toContain('production already serves the last good deploy');
  });
});
