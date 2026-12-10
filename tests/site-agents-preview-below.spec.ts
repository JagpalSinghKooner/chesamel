import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { CLOUDFLARE_PAGES, previewBelow, toCommitInfo, type CfRun, type CommitInfo } from '../.github/agents/preview-retry.ts';
import { sweepAction, type CheckRun, type SweepPull } from '../.github/agents/review-rules.ts';
import { needsPreview } from '../.github/agents/test-selection.ts';

// #1255: the review gate accepts the Preview CI's wait accepted. A head
// Cloudflare skipped (no `Cloudflare Pages` of its own) counts the green
// Preview of the commit below it with the same website, by one shared rule
// (previewBelow, on previewCandidates and previewState), and chesamel-bot
// posts the head's green check naming that Preview.

const sha = (c: string) => c.repeat(40);
const URL_1 = 'https://1a2b3c4d.chesamel.pages.dev';
const CF = { slug: 'cloudflare-workers-and-pages' };
const greenCf = { name: CLOUDFLARE_PAGES, status: 'completed', conclusion: 'success', output: { summary: `Preview: ${URL_1}` }, app: CF };
const files = (...f: string[]) => f.map((filename) => ({ filename }));

// sha('2') is the head: its push only touched a docs file, so Cloudflare skipped it.
// sha('1') below it changed the website and has Cloudflare's green Preview.
const COMMITS: CommitInfo[] = [
  { sha: sha('2'), parents: [sha('1')], files: files('docs/changes-from-live.md') },
  { sha: sha('1'), parents: [sha('0')], files: files('src/pages/index.astro') },
];
const chain = (commits: CommitInfo[]) => async (s: string) => commits.find((c) => c.sha === s) ?? null;
const checksOf = (by: Record<string, CfRun[]>) => async (s: string) => by[s] ?? [];

test.describe('previewBelow: one rule, shared with CI\'s wait', () => {
  test('a head with no Cloudflare check of its own takes the green Preview of the commit below with the same website', async () => {
    expect(await previewBelow({ head: sha('2'), read: chain(COMMITS), needs: needsPreview, checks: checksOf({ [sha('1')]: [greenCf] }) })).toEqual({ sha: sha('1'), url: URL_1 });
    // chesamel-bot's own check on the head is never Cloudflare's.
    const bot = { ...greenCf, app: { slug: 'chesamel-bot' } };
    expect(await previewBelow({ head: sha('2'), read: chain(COMMITS), needs: needsPreview, checks: checksOf({ [sha('2')]: [bot], [sha('1')]: [greenCf] }) })).toEqual({ sha: sha('1'), url: URL_1 });
  });

  test('a head whose website differs from every commit with a Preview gets none: it still waits', async () => {
    const changed = [{ sha: sha('2'), parents: [sha('1')], files: files('src/pages/about.astro') }, ...COMMITS.slice(1)];
    expect(await previewBelow({ head: sha('2'), read: chain(changed), needs: needsPreview, checks: checksOf({ [sha('1')]: [greenCf] }) })).toBeNull();
    // Unreadable commits are doubt: the head alone, so none.
    expect(await previewBelow({ head: sha('2'), read: async () => null, needs: needsPreview, checks: checksOf({ [sha('1')]: [greenCf] }) })).toBeNull();
  });

  test("the head's own Cloudflare check decides, and a Preview below still going or red is no Preview", async () => {
    const queued = { name: CLOUDFLARE_PAGES, status: 'queued', conclusion: null, app: CF };
    const red = { name: CLOUDFLARE_PAGES, status: 'completed', conclusion: 'failure', app: CF };
    expect(await previewBelow({ head: sha('2'), read: chain(COMMITS), needs: needsPreview, checks: checksOf({ [sha('2')]: [queued], [sha('1')]: [greenCf] }) })).toBeNull();
    expect(await previewBelow({ head: sha('2'), read: chain(COMMITS), needs: needsPreview, checks: checksOf({ [sha('1')]: [queued] }) })).toBeNull();
    expect(await previewBelow({ head: sha('2'), read: chain(COMMITS), needs: needsPreview, checks: checksOf({ [sha('1')]: [red] }) })).toBeNull();
  });

  test("toCommitInfo reads GitHub's commit shape, and preview-wait.ts and both review scripts use it and the rule", () => {
    expect(toCommitInfo({ sha: sha('2'), parents: [{ sha: sha('1') }] })).toEqual({ sha: sha('2'), parents: [sha('1')], files: [] });
    const wait = readFileSync('.github/agents/preview-wait.ts', 'utf8');
    expect(wait).toContain('previewCandidates(');
    expect(wait).toContain('toCommitInfo');
    for (const f of ['review-gate.ts', 'review-sweep.ts']) expect(readFileSync(`.github/agents/${f}`, 'utf8'), f).toContain('previewBelow({');
  });
});

// ---------------------------------------------------------------------------
// The gate and pages-check.ts, run for real with fetch() stubbed.

interface Route {
  match: string;
  method?: string;
  status?: number;
  body?: unknown;
}

function run(script: string, env: Record<string, string>, routes: Route[]) {
  const dir = mkdtempSync(join(tmpdir(), 'preview-below-'));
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
    const res = spawnSync(process.execPath, ['--import', pathToFileURL(stub).href, resolve(script)], {
      cwd: dir,
      env: { PATH: process.env.PATH ?? '', GITHUB_REPOSITORY: 'owner/repo', GITHUB_TOKEN: 'gh-token', GITHUB_STEP_SUMMARY: summary, GITHUB_OUTPUT: output, ...env },
      encoding: 'utf8',
    });
    const calls = readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l) as { method: string; path: string; body: string });
    return { status: res.status, out: `${res.stdout}${res.stderr}`, calls, summary: readFileSync(summary, 'utf8'), output: readFileSync(output, 'utf8') };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const GREEN_CI = [
  { name: 'Build and test', status: 'completed', conclusion: 'success' },
  { name: 'URL parity on Preview', status: 'completed', conclusion: 'success' },
];
const PULL = { number: 1133, state: 'open', body: '', changed_files: 1, labels: [{ name: 'agent-pr' }], user: { login: 'chesamel-bot[bot]' }, head: { sha: sha('2'), ref: '1049-x', repo: { full_name: 'owner/repo' } }, base: { sha: sha('b'), ref: 'main' } };

function gate(opts: { headChecks?: unknown[]; head?: CommitInfo; belowChecks?: unknown[] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'gate-1255-'));
  try {
    const event = join(dir, 'event.json');
    writeFileSync(event, JSON.stringify({ workflow_run: { id: 11, event: 'pull_request', conclusion: 'success', run_attempt: 1, head_sha: sha('2'), head_repository: { full_name: 'owner/repo' }, pull_requests: [{ number: 1133 }] } }));
    const head = opts.head ?? COMMITS[0];
    return run('.github/agents/review-gate.ts', { GITHUB_EVENT_NAME: 'workflow_run', GITHUB_EVENT_PATH: event }, [
      { match: '/pulls/1133/files', body: files('tests/role-scope.spec.ts') },
      { match: '/pulls/1133', body: PULL },
      // GitHub filters by check_name, as the rule asks.
      { match: `/commits/${sha('2')}/check-runs?check_name=`, body: { check_runs: opts.headChecks ?? [] } },
      { match: `/commits/${sha('2')}/check-runs`, body: { check_runs: [...GREEN_CI, ...(opts.headChecks ?? [])] } },
      { match: `/commits/${sha('1')}/check-runs`, body: { check_runs: opts.belowChecks ?? [greenCf] } },
      { match: `/commits/${sha('2')}`, body: { sha: head.sha, parents: head.parents.map((p) => ({ sha: p })), files: head.files } },
      { match: `/commits/${sha('1')}`, body: { sha: sha('1'), parents: [{ sha: sha('0') }], files: files('src/pages/index.astro') } },
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test.describe('the review gate', () => {
  test("a website head Cloudflare skipped goes to review with the Preview below it, and chesamel-bot posts the head's check naming it", () => {
    const r = gate();
    expect(r.status, r.out).toBe(0);
    expect(r.output).toContain('go=review');
    expect(r.output).toContain(`preview=${URL_1}\n`);
    expect(r.output).toContain('pages=post\n');
    expect(r.output).toContain(`pages_sha=${sha('1')}\n`);
    expect(r.output).toContain(`pages_url=${URL_1}\n`);
    expect(r.summary).toContain('#1255');
  });

  test("with chesamel-bot's check already on the head it reviews with that Preview and posts no second one", () => {
    const r = gate({ headChecks: [{ ...greenCf, app: { slug: 'chesamel-bot' } }] });
    expect(r.output).toContain('go=review');
    expect(r.output).toContain(`preview=${URL_1}\n`);
    expect(r.output).not.toContain('pages=');
  });

  test('a head whose website differs from every commit with a Preview still waits, even with a green check of chesamel-bot\'s', () => {
    const changed = { sha: sha('2'), parents: [sha('1')], files: files('src/pages/about.astro') };
    const waiting = gate({ head: changed });
    expect(waiting.status, waiting.out).toBe(0);
    expect(waiting.output).toContain('go=skip');
    expect(waiting.output).not.toContain('pages=');
    const bot = gate({ head: changed, headChecks: [{ ...greenCf, app: { slug: 'chesamel-bot' } }] });
    expect(bot.output).toContain('go=skip');
    expect(bot.output).toContain('preview=\n');
  });

  test("a Preview below still building waits; the head's own Cloudflare check decides as before", () => {
    expect(gate({ belowChecks: [{ name: CLOUDFLARE_PAGES, status: 'in_progress', conclusion: null, app: CF }] }).output).toContain('go=skip');
    const own = gate({ headChecks: [{ ...greenCf, output: { summary: 'https://99999999.chesamel.pages.dev' } }] });
    expect(own.output).toContain('go=review');
    expect(own.output).toContain('preview=https://99999999.chesamel.pages.dev\n');
    expect(own.output).not.toContain('pages=');
    // No commit read and no check read below when the head has Cloudflare's own.
    expect(own.calls.some((c) => c.path.startsWith(`/commits/${sha('1')}`))).toBe(false);
  });
});

test.describe("chesamel-bot's check names that Preview", () => {
  test('pages-check.ts with PREVIEW_SHA and PREVIEW_URL posts a green check naming the commit and its Preview', () => {
    const r = run('.github/agents/pages-check.ts', { PR: '1133', SHA: sha('2'), PREVIEW_SHA: sha('1'), PREVIEW_URL: URL_1 }, [{ method: 'POST', match: '/check-runs', status: 201, body: {} }]);
    expect(r.status, r.out).toBe(0);
    const posted = r.calls.filter((c) => c.method === 'POST');
    expect(posted).toHaveLength(1);
    const body = JSON.parse(posted[0].body);
    expect(body).toMatchObject({ name: CLOUDFLARE_PAGES, head_sha: sha('2'), status: 'completed', conclusion: 'success', output: { title: `Preview of ${sha('1').slice(0, 7)}` } });
    expect(body.output.summary).toContain(URL_1);
    expect(body.output.summary).toContain(sha('1').slice(0, 7));
  });

  test('a malformed Preview, half the pair, or one on main posts nothing', () => {
    for (const env of <Record<string, string>[]>[
      { PR: '1133', PREVIEW_SHA: sha('1'), PREVIEW_URL: 'https://evil.example' },
      { PR: '1133', PREVIEW_SHA: sha('1') },
      { PR: '1133', PREVIEW_URL: URL_1 },
      { PR: 'main', PREVIEW_SHA: sha('1'), PREVIEW_URL: URL_1 },
    ]) {
      const r = run('.github/agents/pages-check.ts', { SHA: sha('2'), ...env }, [{ method: 'POST', match: '/check-runs', status: 201, body: {} }]);
      expect(r.status, JSON.stringify(env)).not.toBe(0);
      expect(r.calls.some((c) => c.method === 'POST')).toBe(false);
    }
  });

  test("review.yml's gate passes the commit and the Preview on, and the `pages` job hands them to pages-check.ts", () => {
    const yml = readFileSync('.github/workflows/review.yml', 'utf8');
    expect(yml).toContain('pages_sha: ${{ steps.gate.outputs.pages_sha }}');
    expect(yml).toContain('pages_url: ${{ steps.gate.outputs.pages_url }}');
    expect(yml).toContain('PREVIEW_SHA: ${{ needs.gate.outputs.pages_sha }}');
    expect(yml).toContain('PREVIEW_URL: ${{ needs.gate.outputs.pages_url }}');
  });
});

test.describe('the sweep', () => {
  test('a head read through the Preview below is reviewed, as the gate would', () => {
    const p: SweepPull = {
      number: 1133,
      author: 'chesamel-bot[bot]',
      fork: false,
      ci: { id: 11, status: 'completed', conclusion: 'success', attempt: 1, finishedAt: '2026-12-10T09:00:00Z' },
      reviewed: false,
      running: false,
      checks: GREEN_CI as CheckRun[],
    };
    const now = Date.parse('2026-12-10T12:00:00Z');
    expect(sweepAction(p, now).do).toBe('skip');
    expect(sweepAction({ ...p, previewFree: true }, now)).toEqual({ do: 'review' });
  });

  test('review-sweep.ts starts the review of a head Cloudflare skipped', () => {
    const r = run('.github/agents/review-sweep.ts', {}, [
      { match: '/pulls?state=open', body: [{ number: 1133, user: { login: 'chesamel-bot[bot]' }, head: { sha: sha('2'), repo: { full_name: 'owner/repo' } } }] },
      { match: '/actions/workflows/review.yml/runs', body: { workflow_runs: [] } },
      { match: '/actions/workflows/usage-limit-wait.yml/runs', body: { workflow_runs: [] } },
      { match: '/actions/workflows/ci.yml/runs', body: { workflow_runs: [{ id: 11, status: 'completed', conclusion: 'success', run_attempt: 1, updated_at: '2026-01-01T00:00:00Z' }] } },
      { match: `/commits/${sha('2')}/check-runs?check_name=${encodeURIComponent(CLOUDFLARE_PAGES)}`, body: { check_runs: [] } },
      { match: `/commits/${sha('2')}/check-runs`, body: { check_runs: GREEN_CI } },
      { match: `/commits/${sha('1')}/check-runs`, body: { check_runs: [greenCf] } },
      { match: `/commits/${sha('2')}`, body: { sha: sha('2'), parents: [{ sha: sha('1') }], files: files('docs/changes-from-live.md') } },
      { match: `/commits/${sha('1')}`, body: { sha: sha('1'), parents: [{ sha: sha('0') }], files: files('src/pages/index.astro') } },
      { match: '/pulls/1133/files', body: files('tests/role-scope.spec.ts') },
      { method: 'POST', match: '/actions/workflows/review.yml/dispatches', status: 204 },
    ]);
    expect(r.status, r.out).toBe(0);
    expect(r.calls.filter((c) => c.method === 'POST').map((c) => c.path)).toEqual(['/actions/workflows/review.yml/dispatches']);
  });
});
