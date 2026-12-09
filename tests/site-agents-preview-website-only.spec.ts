import { test, expect } from '@playwright/test';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { JOBS } from '../.github/agents/apps.ts';
import {
  MAX_CANDIDATES,
  PREVIEW_DOWN,
  PREVIEW_DOWN_EVENT,
  PREVIEW_JOB,
  PREVIEW_TIMEOUT_STEP,
  lateRerun,
  onlyPreviewTimedOut,
  previewCandidates,
  previewDownText,
  previewState,
  shouldPostOutage,
  type CommitInfo,
} from '../.github/agents/preview-retry.ts';
import { CLOUDFLARE_PAGES, nextAction, sweepAction, withoutPreview, type CheckRun, type SweepPull } from '../.github/agents/review-rules.ts';
import { NO_PREVIEW_PATHS, kindOf, needsPreview, watchPathMatches } from '../.github/agents/test-selection.ts';

// #1063: Previews only for website changes, CI waits for Cloudflare's own
// "done", and hands-free retries. The Project Manager's Settled decisions
// 1 to 9 (8 Dec 2026); one describe per decision.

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

// ---------------------------------------------------------------------------
// fetch() stubbed, a script run for real (as tests/site-agents-preview-retry.spec.ts does).

interface Route {
  match: string;
  method?: string;
  status?: number;
  body?: unknown;
}

function run(script: string, env: Record<string, string>, routes: Route[], files: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'preview-1063-'));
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
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(dirname(join(cwd, name)), { recursive: true });
      writeFileSync(join(cwd, name), text);
    }
    const res = spawnSync(process.execPath, ['--import', pathToFileURL(stub).href, resolve(script)], {
      cwd,
      env: { PATH: process.env.PATH ?? '', GITHUB_REPOSITORY: 'owner/repo', GITHUB_TOKEN: 'gh-token', GITHUB_STEP_SUMMARY: summary, GITHUB_OUTPUT: output, ...env },
      encoding: 'utf8',
    });
    const calls = readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l) as { method: string; path: string; body: string });
    return { status: res.status, out: `${res.stdout}${res.stderr}`, calls, summary: readFileSync(summary, 'utf8'), output: readFileSync(output, 'utf8') };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------

test.describe('1. Previews only for website changes: one rule', () => {
  test("`*` matches any characters, `/` included, as Cloudflare's build watch paths do", () => {
    expect(watchPathMatches('docs/*', 'docs/a/b.md')).toBe(true);
    expect(watchPathMatches('tests/site-agents-*', 'tests/site-agents-x.spec.ts')).toBe(true);
    expect(watchPathMatches('AGENTS.md', 'AGENTS.md')).toBe(true);
    expect(watchPathMatches('AGENTS.md', 'src/AGENTS.md')).toBe(false);
    expect(watchPathMatches('.github/*', 'x.github/y')).toBe(false);
  });

  test('the website, its build setup and anything unknown need a Preview', () => {
    for (const path of [
      'src/pages/index.astro',
      'src/content/blog/a.md',
      'public/_redirects',
      'urls/inventory.json',
      'astro.config.mjs',
      'package.json',
      'package-lock.json',
      'tsconfig.json',
      '.node-version',
      '.npmrc',
      'scripts/prune-originals.ts',
      'tests/smoke.spec.ts',
      'tests/url-parity/site.spec.ts',
      'website.md',
      'something-new.txt',
    ]) {
      expect(needsPreview([path]), path).toBe(true);
      expect(NO_PREVIEW_PATHS.some((g) => watchPathMatches(g, path)), path).toBe(false);
    }
  });

  test('the engine, the docs and the Slack Worker need none', () => {
    expect(
      needsPreview([
        '.github/agents/review-gate.ts',
        '.github/workflows/ci.yml',
        '.claude/hooks/x.sh',
        'docs/agents/handoff.md',
        'docs/changes-from-live.md',
        'site-agents/developer/role.md',
        'worker/src/relay.ts',
        'tests/site-agents-x.spec.ts',
        'tests/policy-y.spec.ts',
        'AGENTS.md',
        'GLOSSARY.md',
        'README.md',
      ]),
    ).toBe(false);
  });

  test('one website path, a rename out of src/, or no paths at all needs one ("when unsure, build")', () => {
    expect(needsPreview(['docs/a.md', 'src/pages/index.astro'])).toBe(true);
    expect(needsPreview(['docs/moved.md', 'src/content/pages/moved.md'])).toBe(true);
    expect(needsPreview([])).toBe(true);
  });

  test("it is test-selection's engine split: each folder on it is engine there too", () => {
    for (const g of NO_PREVIEW_PATHS.filter((p) => p.endsWith('/*'))) {
      const path = `${g.slice(0, -1)}x/y.ts`;
      expect(['engine', 'full'], path).toContain(kindOf(path));
    }
    expect(kindOf('worker/src/relay.ts')).toBe('engine');
    expect(kindOf('.github/agents/x.ts')).toBe('engine');
  });

  test("CI's step decides from git on the merge commit, and any doubt waits for the Preview", () => {
    const dir = mkdtempSync(join(tmpdir(), 'preview-check-'));
    try {
      const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8' }).trim();
      const write = (path: string, text: string) => {
        mkdirSync(dirname(join(dir, path)), { recursive: true });
        writeFileSync(join(dir, path), text);
      };
      git('init', '-q', '-b', 'main');
      write('src/pages/index.astro', 'a');
      write('docs/a.md', 'a');
      git('add', '.');
      git('commit', '-qm', 'base');
      const check = (head: string) => {
        const output = join(dir, '..', `out-${head.slice(0, 7)}`);
        writeFileSync(output, '');
        spawnSync(process.execPath, [resolve('.github/agents/preview-check.ts')], { cwd: dir, env: { PATH: process.env.PATH ?? '', HEAD_SHA: head, GITHUB_OUTPUT: output }, encoding: 'utf8' });
        return readFileSync(output, 'utf8');
      };
      const merge = (branch: string, path: string) => {
        git('checkout', '-qb', branch, 'main');
        write(path, branch);
        git('add', '.');
        git('commit', '-qm', branch);
        const head = git('rev-parse', 'HEAD');
        git('checkout', '-q', '--detach', 'main');
        git('merge', '-q', '--no-ff', '-m', 'merge', head);
        return head;
      };
      const engine = merge('engine', 'docs/a.md');
      expect(check(engine)).toBe('needed=false\n');
      expect(check(sha('f'))).toBe('needed=true\n');
      const site = merge('site', 'src/pages/index.astro');
      expect(check(site)).toBe('needed=true\n');
    } finally {
      rmSync(dir, { recursive: true, force: true });
      for (const f of ['engine', 'site']) rmSync(join(dir, '..', `out-${f}`), { force: true });
    }
  });
});

test.describe('2. Engine-only pull requests pass without a Preview', () => {
  const parity = job('ci.yml', 'preview-parity');

  test("CI's parity job asks main's rule, then skips the wait and the parity check when no Preview is needed", () => {
    const need = step(parity, 'Preview needed?');
    expect(need).toContain('id: need');
    expect(need).toContain('rule=.main-rules/.github/agents/preview-check.ts');
    expect(need).toContain('echo "needed=true"');
    expect(step(parity, 'Wait for the Cloudflare Preview')).toContain("if: steps.need.outputs.needed != 'false'");
    expect(step(parity, 'Check URL parity against the Preview')).toContain("steps.need.outputs.needed != 'false'");
    expect(step(parity, 'No Preview needed, so no parity to check')).toContain("if: steps.need.outputs.needed == 'false'");
    expect(parity).not.toMatch(/secrets\./);
  });

  test("withoutPreview: Cloudflare's own check (missing, queued, skipped or red) doesn't count; a green one stands in", () => {
    const green = (name: string): CheckRun => ({ name, status: 'completed', conclusion: 'success' });
    for (const cf of [[], [{ name: CLOUDFLARE_PAGES, status: 'queued', conclusion: null }], [{ name: CLOUDFLARE_PAGES, status: 'completed', conclusion: 'failure' }]] as CheckRun[][]) {
      const checks = withoutPreview([green('Build and test'), green('URL parity on Preview'), ...cf]);
      expect(checks.filter((c) => c.name === CLOUDFLARE_PAGES)).toEqual([{ name: CLOUDFLARE_PAGES, status: 'completed', conclusion: 'success', summary: '' }]);
    }
  });

  const PULL = { number: 5, state: 'open', body: '', changed_files: 1, labels: [], user: { login: 'chesamel-bot[bot]' }, head: { sha: sha('1'), ref: '5-x', repo: { full_name: 'owner/repo' } }, base: { sha: sha('b'), ref: 'main' } };
  const GREEN_CI = [
    { name: 'Build and test', status: 'completed', conclusion: 'success' },
    { name: 'URL parity on Preview', status: 'completed', conclusion: 'success' },
  ];
  function gate(files: unknown[], checks: unknown[]) {
    const dir = mkdtempSync(join(tmpdir(), 'gate-1063-'));
    try {
      const event = join(dir, 'event.json');
      writeFileSync(event, JSON.stringify({ workflow_run: { id: 11, event: 'pull_request', conclusion: 'success', run_attempt: 1, head_sha: sha('1'), head_repository: { full_name: 'owner/repo' }, pull_requests: [{ number: 5 }] } }));
      return run('.github/agents/review-gate.ts', { GITHUB_EVENT_NAME: 'workflow_run', GITHUB_EVENT_PATH: event }, [
        { match: '/pulls/5/files', body: files },
        { match: '/pulls/5', body: PULL },
        { match: `/commits/${sha('1')}/check-runs`, body: { check_runs: checks } },
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  test('the gate reviews an engine-only head with no Cloudflare check, and has chesamel-bot post one', () => {
    const r = gate([{ filename: '.github/agents/x.ts' }], GREEN_CI);
    expect(r.status, r.out).toBe(0);
    expect(r.output).toContain('go=review');
    expect(r.output).toContain('pages=post');
    expect(r.output).toContain('preview=\n');
  });

  test("an engine-only head whose Cloudflare build was skipped or red still reviews; one with chesamel-bot's check already posts none", () => {
    const skipped = gate([{ filename: 'docs/a.md' }], [...GREEN_CI, { name: CLOUDFLARE_PAGES, status: 'completed', conclusion: 'failure', app: { slug: 'cloudflare-workers-and-pages' } }]);
    expect(skipped.output).toContain('go=review');
    expect(skipped.output).toContain('pages=post');
    const posted = gate([{ filename: 'docs/a.md' }], [...GREEN_CI, { name: CLOUDFLARE_PAGES, status: 'completed', conclusion: 'success', app: { slug: 'chesamel-bot' } }]);
    expect(posted.output).toContain('go=review');
    expect(posted.output).not.toContain('pages=');
  });

  test('a website head never gets chesamel-bot\'s check: it waits for Cloudflare\'s, and its red counts', () => {
    const waiting = gate([{ filename: 'src/pages/index.astro' }], GREEN_CI);
    expect(waiting.output).toContain('go=skip');
    expect(waiting.output).not.toContain('pages=');
    const red = gate([{ filename: 'src/pages/index.astro' }], [...GREEN_CI, { name: CLOUDFLARE_PAGES, status: 'completed', conclusion: 'failure', app: { slug: 'cloudflare-workers-and-pages' } }]);
    expect(red.output).toContain('go=red');
    expect(red.output).not.toContain('pages=');
    // A file list shorter than the pull request's (cut short) is a website change.
    const short = gate([], GREEN_CI);
    expect(short.output).toContain('go=skip');
  });

  test("review.yml's `pages` job posts it with chesamel-bot's token, before the verdict", () => {
    const pages = job('review.yml', 'pages');
    expect(pages).toContain('needs: gate');
    expect(pages).toContain("if: needs.gate.outputs.pages == 'post'");
    expect(pages).toContain('environment: agents');
    expect(pages).toContain('permission-checks: write');
    expect(pages).toContain('run: node .github/agents/pages-check.ts');
    expect(pages).not.toMatch(/npm (ci|install)|npx |pr\//);
    expect(JOBS['review.yml:pages']).toBe('bot');
    expect(job('review.yml', 'verdict')).toContain('needs: [gate, review, pages]');
    expect(job('review.yml', 'gate')).toContain('pages: ${{ steps.gate.outputs.pages }}');
  });

  test('pages-check.ts posts a green `Cloudflare Pages` on the head', () => {
    const r = run('.github/agents/pages-check.ts', { PR: '5', SHA: sha('1') }, [{ method: 'POST', match: '/check-runs', status: 201, body: {} }]);
    expect(r.status, r.out).toBe(0);
    const posted = r.calls.filter((c) => c.method === 'POST');
    expect(posted).toHaveLength(1);
    expect(JSON.parse(posted[0].body)).toMatchObject({ name: CLOUDFLARE_PAGES, head_sha: sha('1'), status: 'completed', conclusion: 'success', output: { title: 'No Preview needed' } });
  });

  test('the sweep reviews an engine-only head with no Cloudflare check', () => {
    const p: SweepPull = {
      number: 5,
      author: 'chesamel-bot[bot]',
      fork: false,
      ci: { id: 11, status: 'completed', conclusion: 'success', attempt: 1, finishedAt: '2026-12-08T00:00:00Z' },
      reviewed: false,
      running: false,
      checks: GREEN_CI as CheckRun[],
    };
    const now = Date.parse('2026-12-08T01:00:00Z');
    expect(sweepAction(p, now).do).toBe('skip');
    expect(sweepAction({ ...p, previewFree: true }, now)).toEqual({ do: 'review' });
  });
});

test.describe("3. CI waits for Cloudflare's own done", () => {
  const files = (...f: string[]) => f.map((filename) => ({ filename }));
  const chain = (commits: CommitInfo[]) => async (s: string) => commits.find((c) => c.sha === s) ?? null;

  test('a head that changes the website is the only commit watched', async () => {
    const c = await previewCandidates(sha('1'), chain([{ sha: sha('1'), parents: [sha('0')], files: files('src/a.astro') }]), needsPreview);
    expect(c).toEqual([sha('1')]);
  });

  test("a head whose last pushes only touched NO_PREVIEW_PATHS also accepts the Preview of the commit that last changed the website, never one below it", async () => {
    const commits = [
      { sha: sha('3'), parents: [sha('2')], files: files('docs/changes-from-live.md') },
      { sha: sha('2'), parents: [sha('1')], files: files('tests/site-agents-x.spec.ts') },
      { sha: sha('1'), parents: [sha('0')], files: files('src/a.astro', 'docs/b.md') },
      { sha: sha('0'), parents: [], files: files('docs/c.md') },
    ];
    expect(await previewCandidates(sha('3'), chain(commits), needsPreview)).toEqual([sha('3'), sha('2'), sha('1')]);
  });

  test('at most MAX_CANDIDATES commits, and an unreadable or huge commit ends the list', async () => {
    const long = Array.from({ length: 9 }, (_, i) => ({ sha: sha(String(i + 1)), parents: [sha(String(i))], files: files('docs/a.md') }));
    expect(await previewCandidates(sha('9'), chain(long), needsPreview)).toHaveLength(MAX_CANDIDATES);
    expect(await previewCandidates(sha('9'), async () => null, needsPreview)).toEqual([sha('9')]);
    expect(await previewCandidates(sha('9'), async () => Promise.reject(new Error('500')), needsPreview)).toEqual([sha('9')]);
    const huge = { sha: sha('9'), parents: [sha('8')], files: Array.from({ length: 300 }, (_, i) => ({ filename: `docs/${i}.md` })) };
    expect(await previewCandidates(sha('9'), chain([huge]), needsPreview)).toEqual([sha('9')]);
  });

  test("chesamel-bot's own check is never Cloudflare's; a green one anywhere is up, one going waits, else the nearest red is red", () => {
    const green = { status: 'completed', conclusion: 'success', output: { summary: 'https://1a2b3c4d.chesamel.pages.dev' } };
    expect(previewState([{ sha: sha('2'), runs: [{ ...green, app: { slug: 'chesamel-bot' } }] }])).toEqual({ do: 'wait', why: 'Cloudflare Pages: not started' });
    expect(previewState([{ sha: sha('2'), runs: [] }, { sha: sha('1'), runs: [green] }])).toEqual({ do: 'up', url: 'https://1a2b3c4d.chesamel.pages.dev', sha: sha('1') });
    expect(previewState([{ sha: sha('2'), runs: [{ status: 'queued', conclusion: null }] }, { sha: sha('1'), runs: [{ status: 'completed', conclusion: 'failure' }] }]).do).toBe('wait');
    expect(previewState([{ sha: sha('2'), runs: [{ status: 'completed', conclusion: 'failure' }] }])).toEqual({ do: 'red', why: `Cloudflare Pages deploy concluded failure on ${sha('2').slice(0, 7)}` });
    expect(previewState([{ sha: sha('2'), runs: [{ status: 'completed', conclusion: 'success', output: { summary: 'done' } }] }]).do).toBe('red');
  });

  test("preview-wait.ts reads GitHub's commit shape and takes the Preview of the commit Cloudflare built", () => {
    const routes = [
      { match: `/commits/${sha('2')}/check-runs`, body: { check_runs: [] } },
      { match: `/commits/${sha('1')}/check-runs`, body: { check_runs: [{ status: 'completed', conclusion: 'success', output: { summary: 'https://1a2b3c4d.chesamel.pages.dev' }, app: { slug: 'cloudflare-workers-and-pages' } }] } },
      { match: `/commits/${sha('2')}`, body: { sha: sha('2'), parents: [{ sha: sha('1') }], files: [{ filename: 'docs/changes-from-live.md' }] } },
      { match: `/commits/${sha('1')}`, body: { sha: sha('1'), parents: [{ sha: sha('0') }], files: [{ filename: 'src/pages/index.astro' }] } },
    ];
    const r = run('.github/agents/preview-wait.ts', { SHA: sha('2') }, routes);
    expect(r.status, r.out).toBe(0);
    expect(r.output).toBe('url=https://1a2b3c4d.chesamel.pages.dev\n');
    const red = run('.github/agents/preview-wait.ts', { SHA: sha('1') }, [
      { match: `/commits/${sha('1')}/check-runs`, body: { check_runs: [{ status: 'completed', conclusion: 'failure', app: { slug: 'cloudflare-workers-and-pages' } }] } },
      { match: `/commits/${sha('1')}`, body: { sha: sha('1'), parents: [{ sha: sha('0') }], files: [{ filename: 'src/pages/index.astro' }] } },
    ]);
    expect(red.status).toBe(1);
    expect(red.out).toContain('::error::Cloudflare Pages deploy concluded failure');
  });

  test('the step is named for 30 minutes, inside a 50-minute job', () => {
    const parity = job('ci.yml', 'preview-parity');
    expect(PREVIEW_TIMEOUT_STEP).toBe('Preview not up after 30 minutes');
    expect(step(parity, PREVIEW_TIMEOUT_STEP)).toContain('within 30 minutes');
    expect(parity).toContain('timeout-minutes: 50');
  });
});

test.describe('4. An automatic second chance', () => {
  const TIMED_OUT = [
    { name: 'Build and test', conclusion: 'success', steps: [] },
    { name: PREVIEW_JOB, conclusion: 'failure', steps: [{ name: PREVIEW_TIMEOUT_STEP, conclusion: 'failure' }] },
  ];

  test('lateRerun: only a finished red CI whose Preview wait ran out', () => {
    const red = { status: 'completed', conclusion: 'failure' };
    expect(lateRerun(red, TIMED_OUT)).toBe(true);
    // A run from before #1063, whose step said 10 minutes.
    expect(lateRerun(red, [{ name: PREVIEW_JOB, steps: [{ name: 'Preview not up after 10 minutes', conclusion: 'failure' }] }])).toBe(true);
    expect(lateRerun({ status: 'in_progress', conclusion: null }, TIMED_OUT)).toBe(false);
    expect(lateRerun({ status: 'completed', conclusion: 'success' }, TIMED_OUT)).toBe(false);
    expect(lateRerun(red, [{ name: PREVIEW_JOB, steps: [{ name: 'Check URL parity against the Preview', conclusion: 'failure' }] }])).toBe(false);
    expect(lateRerun(null, TIMED_OUT)).toBe(false);
  });

  test("preview-late.yml runs on Cloudflare's finished check, with only the job token's actions write", () => {
    const text = yml('preview-late.yml');
    expect(text).toMatch(/on:\n {2}check_run:\n {4}types: \[completed\]/);
    expect(text).toContain("if: github.event.check_run.name == 'Cloudflare Pages' && github.event.check_run.app.slug != 'chesamel-bot'");
    expect(text).toContain('actions: write');
    expect(text).not.toMatch(/secrets\.|environment:|create-github-app-token|^\s+pull_request_target:/m);
    expect(text).toContain('ref: main');
    expect(text).toContain('run: node .github/agents/preview-late.ts');
  });

  test('preview-late.ts re-runs the failed jobs of each open pull request whose CI timed out on the Preview', () => {
    const PULL = { number: 5, state: 'open', head: { sha: sha('1'), repo: { full_name: 'owner/repo' } } };
    const r = run('.github/agents/preview-late.ts', { SHA: sha('1'), PRS: '[5]' }, [
      { match: `/commits/${sha('1')}/pulls`, body: [PULL] },
      { match: '/actions/workflows/ci.yml/runs', body: { workflow_runs: [{ id: 11, status: 'completed', conclusion: 'failure' }] } },
      { match: '/actions/runs/11/jobs', body: { jobs: TIMED_OUT } },
      { method: 'POST', match: '/actions/runs/11/rerun-failed-jobs', status: 201, body: {} },
    ]);
    expect(r.status, r.out).toBe(0);
    expect(r.calls.filter((c) => c.method === 'POST').map((c) => c.path)).toEqual(['/actions/runs/11/rerun-failed-jobs']);

    const other = run('.github/agents/preview-late.ts', { SHA: sha('1'), PRS: '[5]' }, [
      { match: `/commits/${sha('1')}/pulls`, body: [PULL] },
      { match: '/actions/workflows/ci.yml/runs', body: { workflow_runs: [{ id: 11, status: 'completed', conclusion: 'failure' }] } },
      { match: '/actions/runs/11/jobs', body: { jobs: [{ name: 'Build and test', conclusion: 'failure', steps: [] }] } },
    ]);
    expect(other.status, other.out).toBe(0);
    expect(other.calls.some((c) => c.method === 'POST')).toBe(false);
  });
});

test.describe('5. A slow or broken Cloudflare never costs a fix round', () => {
  const TIMED_OUT = [
    { name: 'Test shard 1 of 3', conclusion: 'success', steps: [] },
    { name: PREVIEW_JOB, conclusion: 'failure', steps: [{ name: PREVIEW_TIMEOUT_STEP, conclusion: 'failure' }] },
  ];

  test("before #1063 a second timeout was a counted `Red check` on an agent's pull request", () => {
    // What the gate said then: `red`, which the verdict posts as `Red check`, a counted fix round.
    expect(nextAction({ outcome: 'red-check', agentPr: true, rebaseHead: false, roundsBefore: 0 })).toEqual({ do: 'wake', round: 1 });
  });

  test('onlyPreviewTimedOut: the Preview wait ran out and no other job is red', () => {
    expect(onlyPreviewTimedOut(TIMED_OUT)).toBe(true);
    expect(onlyPreviewTimedOut([...TIMED_OUT, { name: 'Build and test', conclusion: 'failure', steps: [] }])).toBe(false);
    expect(onlyPreviewTimedOut([{ name: PREVIEW_JOB, conclusion: 'failure', steps: [{ name: 'Wait for the Cloudflare Preview', conclusion: 'failure' }] }])).toBe(false);
  });

  function gate(attempt: number, jobs: unknown) {
    const dir = mkdtempSync(join(tmpdir(), 'gate-down-'));
    try {
      const event = join(dir, 'event.json');
      writeFileSync(event, JSON.stringify({ workflow_run: { id: 11, event: 'pull_request', conclusion: 'failure', run_attempt: attempt, head_sha: sha('1'), head_repository: { full_name: 'owner/repo' }, pull_requests: [{ number: 5 }] } }));
      return run('.github/agents/review-gate.ts', { GITHUB_EVENT_NAME: 'workflow_run', GITHUB_EVENT_PATH: event }, [
        { match: '/actions/runs/11/jobs', body: { jobs } },
        { match: '/pulls/5', body: { number: 5, state: 'open', body: '', changed_files: 1, labels: [{ name: 'agent-pr' }], user: { login: 'chesamel-bot[bot]' }, head: { sha: sha('1'), ref: '5-x', repo: { full_name: 'owner/repo' } }, base: { sha: sha('b'), ref: 'main' } } },
        { match: `/commits/${sha('1')}/check-runs`, body: { check_runs: [{ name: 'URL parity on Preview', status: 'completed', conclusion: 'failure' }] } },
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  test('the gate says preview-down for a later attempt red only on the Preview wait: no review, nothing re-run', () => {
    const r = gate(2, TIMED_OUT);
    expect(r.status, r.out).toBe(0);
    expect(r.output).toContain(`go=${PREVIEW_DOWN}`);
    expect(r.calls.some((c) => c.method === 'POST')).toBe(false);
  });

  test('any other red on a later attempt is red as before', () => {
    const r = gate(2, [...TIMED_OUT, { name: 'Build and test', conclusion: 'failure', steps: [] }]);
    expect(r.output).toContain('go=red');
  });

  test("the verdict never runs on preview-down, so no `Agent review` is posted and nothing counts", () => {
    const verdict = job('review.yml', 'verdict');
    expect(verdict).toContain("needs.gate.outputs.go == 'review' || needs.gate.outputs.go == 'red'");
    expect(verdict).not.toContain(PREVIEW_DOWN);
  });

  test('the sweep never reviews it; once Cloudflare finished on the head it re-runs CI', () => {
    const p: SweepPull = {
      number: 5,
      author: 'chesamel-bot[bot]',
      fork: false,
      ci: { id: 11, status: 'completed', conclusion: 'failure', attempt: 2, finishedAt: '2026-12-08T00:00:00Z' },
      reviewed: false,
      running: false,
      checks: [{ name: 'URL parity on Preview', status: 'completed', conclusion: 'failure' }],
      previewDown: true,
    };
    const now = Date.parse('2026-12-08T01:00:00Z');
    expect(sweepAction(p, now).do).toBe('skip');
    expect(sweepAction({ ...p, checks: [...p.checks, { name: CLOUDFLARE_PAGES, status: 'completed', conclusion: 'success', app: 'cloudflare-workers-and-pages' }] }, now)).toEqual({ do: 'retry', run: 11 });
    expect(sweepAction({ ...p, checks: [...p.checks, { name: CLOUDFLARE_PAGES, status: 'completed', conclusion: 'success', app: 'chesamel-bot' }] }, now).do).toBe('skip');
  });
});

test.describe('6. Hands-free through an outage', () => {
  test('one message per outage: never posted, or posted before Cloudflare last went green', () => {
    expect(shouldPostOutage(null, null)).toBe(true);
    expect(shouldPostOutage(1000, null)).toBe(false);
    expect(shouldPostOutage(1000, 500)).toBe(false);
    expect(shouldPostOutage(1000, 2000)).toBe(true);
  });

  test('it says Previews are down, work is paused and carries on by itself', () => {
    const text = previewDownText(12);
    expect(text).toContain('Previews');
    expect(text).toContain('paused');
    expect(text).toContain('carry on by themselves');
    expect(text).toContain('#12');
  });

  test("review.yml's `preview-down` job: main's code, the agents environment, Slack's token, no write", () => {
    const down = job('review.yml', 'preview-down');
    expect(down).toContain("if: needs.gate.outputs.go == 'preview-down'");
    expect(down).toContain('environment: agents');
    expect(down).toContain('SLACK_BOT_TOKEN: ${{ secrets.SLACK_BOT_TOKEN }}');
    expect(down).toContain('run: node .github/agents/preview-down.ts');
    expect(down).not.toMatch(/: write|create-github-app-token|CLOUDFLARE/);
    expect(down).toContain('.github/policy');
  });

  const channels = JSON.stringify({ channels: [{ name: 'web-pm', id: 'CPM', kind: 'project-manager' }] });
  const OURS = { ts: '1765000000.000100', bot_id: 'B1', metadata: { event_type: PREVIEW_DOWN_EVENT } };
  const down = (history: unknown[], greenAt: string | null) =>
    run(
      '.github/agents/preview-down.ts',
      { PR: '12', SLACK_BOT_TOKEN: 'xoxb' },
      [
        { method: 'POST', match: '/api/conversations.history', body: { ok: true, messages: history } },
        { method: 'POST', match: '/api/chat.postMessage', body: { ok: true, ts: '1' } },
        { match: '/pulls?state=open', body: [{ head: { sha: sha('2') } }] },
        { match: '/commits/main', body: { sha: sha('3') } },
        { match: `/commits/${sha('2')}/check-runs`, body: { check_runs: greenAt ? [{ status: 'completed', conclusion: 'success', completed_at: greenAt, app: { slug: 'cloudflare-workers-and-pages' } }] : [] } },
        { match: `/commits/${sha('3')}/check-runs`, body: { check_runs: [{ status: 'completed', conclusion: 'success', completed_at: '2099-01-01T00:00:00Z', app: { slug: 'chesamel-bot' } }] } },
      ],
      { '.github/policy/channels.json': channels },
    );
  const posts = (r: ReturnType<typeof run>) => r.calls.filter((c) => c.path.startsWith('/api/chat.postMessage'));

  test('preview-down.ts posts once in #web-pm with its marker, then not again in the same outage', () => {
    const first = down([], null);
    expect(first.status, first.out).toBe(0);
    expect(posts(first)).toHaveLength(1);
    const body = JSON.parse(posts(first)[0].body);
    expect(body.channel).toBe('CPM');
    expect(body.metadata.event_type).toBe(PREVIEW_DOWN_EVENT);
    // Same outage: Cloudflare hasn't gone green since (chesamel-bot's own green never counts).
    expect(posts(down([OURS], null))).toHaveLength(0);
    expect(posts(down([OURS], '2025-12-01T00:00:00Z'))).toHaveLength(0);
    // A new outage: Cloudflare went green after the last message.
    expect(posts(down([OURS], '2026-12-08T00:00:00Z'))).toHaveLength(1);
  });

  test('a Slack error is a warning, never a red job', () => {
    const r = run('.github/agents/preview-down.ts', { PR: '12', SLACK_BOT_TOKEN: 'xoxb' }, [{ method: 'POST', match: '/api/conversations.history', body: { ok: false, error: 'not_in_channel' } }], {
      '.github/policy/channels.json': channels,
    });
    expect(r.status, r.out).toBe(0);
    expect(r.out).toContain('::warning::');
  });
});

test.describe('7. No new powers', () => {
  test('chesamel-bot gets no Actions permission: every new re-run uses a job token', () => {
    for (const [file, name] of [
      ['review.yml', 'pages'],
      ['review.yml', 'preview-down'],
    ] as const) {
      expect(job(file, name)).not.toMatch(/permission-actions/);
    }
    expect(yml('preview-late.yml')).not.toMatch(/create-github-app-token/);
  });
});
