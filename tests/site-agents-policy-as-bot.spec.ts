import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parse } from 'yaml';
import { BOT_APP, POLICY_CHECK, fromPolicySource, redReasons, APPROVAL_ONLY_MARKER, type CheckRun } from '../.github/agents/review-rules.ts';

// #377: `Policy check` is posted by chesamel-bot, as `Agent review` is. Posted
// with GITHUB_TOKEN, GitHub filed it into the commit's oldest Actions check
// suite, and a skipped or cancelled suite (status.yml's, on #364 and #375) hid
// it from the merge box. The App key stays on main: only policy.yml's posting
// job, on pull_request_target or workflow_dispatch, holds it; an approval's
// pull_request_review run only starts policy.yml on main.

type Step = { uses?: string; run?: string; with?: Record<string, unknown>; env?: Record<string, string> };
type Job = { if?: string; environment?: string; permissions?: Record<string, string>; steps: Step[]; concurrency?: { group: string } };

const text = readFileSync('.github/workflows/policy.yml', 'utf8');
const workflow = parse(text);
const jobs = workflow.jobs as Record<string, Job>;

test.describe('policy.yml (#377)', () => {
  test('runs on pull_request_target, a submitted review and workflow_dispatch with the pull request number', () => {
    expect(Object.keys(workflow.on).sort()).toEqual(['pull_request_review', 'pull_request_target', 'workflow_dispatch']);
    expect(workflow.on.pull_request_target.types).toEqual(['opened', 'synchronize']);
    expect(workflow.on.pull_request_review.types).toEqual(['submitted']);
    expect(workflow.on.workflow_dispatch.inputs.pr.required).toBe(true);
    expect(workflow.permissions).toEqual({});
    expect(workflow.concurrency).toBeUndefined();
  });

  test('two jobs: the posting one and the approval relay', () => {
    expect(Object.keys(jobs).sort()).toEqual(['policy', 'relay']);
  });

  test("the posting job runs only on pull_request_target or workflow_dispatch, in the agents environment, with chesamel-bot's token for Checks alone", () => {
    const job = jobs.policy;
    expect(job.if).toBe("github.event_name == 'pull_request_target' || github.event_name == 'workflow_dispatch'");
    expect(job.environment).toBe('agents');
    expect(job.permissions).not.toHaveProperty('checks');
    expect(job.concurrency?.group).toBe('policy-${{ github.event.pull_request.number || inputs.pr }}');
    const mint = job.steps.find((s) => s.uses?.startsWith('actions/create-github-app-token'));
    expect(mint?.with?.['app-id']).toBe('${{ secrets.CHESAMEL_BOT_APP_ID }}');
    expect(mint?.with?.['private-key']).toBe('${{ secrets.CHESAMEL_BOT_PRIVATE_KEY }}');
    expect(Object.keys(mint?.with ?? {}).filter((k) => k.startsWith('permission-'))).toEqual(['permission-checks']);
    const checkout = job.steps.find((s) => s.uses?.startsWith('actions/checkout'));
    expect(checkout?.with?.ref).toBe('main');
    expect(checkout?.with?.['persist-credentials']).toBe(false);
    const run = job.steps.find((s) => s.run === 'node .github/policy/run.ts');
    expect(run?.env?.CHECK_TOKEN).toBe('${{ steps.token.outputs.token }}');
    // Everything but the check run stays on GITHUB_TOKEN (the comment as github-actions[bot]).
    expect(run?.env?.GITHUB_TOKEN).toBe('${{ github.token }}');
    expect(run?.env?.PR_NUMBER).toBe('${{ github.event.pull_request.number || inputs.pr }}');
  });

  test('the pull_request_review relay holds no secret and no environment, and only starts policy.yml on main', () => {
    const job = jobs.relay;
    // #790: never chesamel-bot's own review (the verdict), which review.yml already re-checks.
    expect(job.if).toBe("github.event_name == 'pull_request_review' && github.event.review.user.login != 'chesamel-bot[bot]'");
    expect(job.environment).toBeUndefined();
    expect(job.permissions).toEqual({ actions: 'write' });
    expect(JSON.stringify(job)).not.toMatch(/secrets\.|create-github-app-token|actions\/checkout/);
    // #586: first, main's gh wrapper that waits out the job token's API limit
    // (by its full path pinned to a commit on main, #1173, never the pull
    // request's copy).
    expect(job.steps).toHaveLength(2);
    expect(Object.keys(job.steps[0]).sort()).toEqual(['name', 'uses']);
    expect((job.steps[0] as { name?: string }).name).toBe('gh waits out the API limit (#586)');
    expect(job.steps[0].uses).toMatch(/^JagpalSinghKooner\/chesamel\/\.github\/actions\/gh-api-limit@[0-9a-f]{40}$/);
    expect(job.steps[1].run).toBe('gh workflow run policy.yml --repo "$GITHUB_REPOSITORY" --ref main -f pr="$PR"');
    expect(job.steps[1].env).toEqual({ GH_TOKEN: '${{ github.token }}', PR: '${{ github.event.pull_request.number }}' });
  });

  test('secrets appear only in the posting job', () => {
    const relay = text.slice(text.indexOf('\n  relay:\n'), text.indexOf('\n  policy:\n'));
    expect(relay).not.toMatch(/secrets\.|environment:/);
    expect(text.match(/secrets\./g)).toHaveLength(2);
  });
});

test.describe('the Actions policy and production-hold.yml (#377)', () => {
  test("policy.yml's Actions policy allows workflow_dispatch", () => {
    const policies = JSON.parse(readFileSync('.github/actions-policies.json', 'utf8')) as { conditions: { workflow_path: { include: string[] } }; rules: { parameters: { allowed_events: string[] } }[] }[];
    const policy = policies.find((p) => p.conditions.workflow_path.include.includes('.github/workflows/policy.yml'));
    expect(policy?.rules[0].parameters.allowed_events.sort()).toEqual(['pull_request_review', 'pull_request_target', 'workflow_dispatch']);
  });

  test("production-hold.yml starts policy.yml on main per open pull request, holding no secret, and never posts the check itself", () => {
    const hold = parse(readFileSync('.github/workflows/production-hold.yml', 'utf8'));
    const job = hold.jobs.policy as Job;
    expect(job.environment).toBeUndefined();
    expect(job.permissions).toEqual({ actions: 'write', 'pull-requests': 'read' });
    const script = job.steps.map((s) => s.run ?? '').join('\n');
    expect(script).toContain('gh workflow run policy.yml --repo "$GITHUB_REPOSITORY" --ref main -f pr="$n"');
    expect(script).not.toContain('run.ts');
    expect(JSON.stringify(job)).not.toMatch(/secrets\./);
  });
});

test.describe('reading the Policy check from chesamel-bot only (#377)', () => {
  const policy = (slug: string | null, conclusion: string, summary = '') => ({ name: POLICY_CHECK, status: 'completed', conclusion, summary, app: slug ? { slug } : null });

  test("chesamel-bot's Policy check counts; GitHub Actions' old one doesn't; other checks pass through", () => {
    expect(fromPolicySource(policy(BOT_APP, 'success'))).toBe(true);
    expect(fromPolicySource(policy('github-actions', 'success'))).toBe(false);
    expect(fromPolicySource(policy(null, 'success'))).toBe(false);
    expect(fromPolicySource({ name: 'Build and test', app: { slug: 'github-actions' } })).toBe(true);
    expect(fromPolicySource({ name: 'Cloudflare Pages', app: { slug: 'cloudflare-workers-and-pages' } })).toBe(true);
  });

  test('an old red Policy check beside a new green one is not red', () => {
    // As the gate and the sweep map them: API check runs to CheckRun.
    const checks = (rs: ReturnType<typeof policy>[]): CheckRun[] => rs.map(({ name, status, conclusion, summary }) => ({ name, status, conclusion, summary }));
    const runs = [policy('github-actions', 'failure', '**AI attribution:** …'), policy(BOT_APP, 'success')];
    expect(redReasons(checks(runs))).toEqual(['`Policy check` is failure']);
    expect(redReasons(checks(runs.filter(fromPolicySource)))).toEqual([]);
    expect(redReasons(checks([policy(BOT_APP, 'failure', '**AI attribution:** …')].filter(fromPolicySource)))).toEqual(['`Policy check` is failure']);
    expect(redReasons(checks([policy(BOT_APP, 'failure', APPROVAL_ONLY_MARKER)].filter(fromPolicySource)))).toEqual([]);
  });

  test('the review gate, the sweep and the status issue filter with it', () => {
    for (const file of ['review-gate.ts', 'review-sweep.ts', 'status.ts']) {
      expect(readFileSync(`.github/agents/${file}`, 'utf8'), file).toMatch(/\.filter\(fromPolicySource\)/);
    }
  });
});

/**
 * Runs run.ts against a stand-in GitHub API (a fetch stub) for a pull request
 * with no ticket that changes AGENTS.md (a gate, #430), so it fails Role scope
 * and the risky path, and comments. Returns each write with
 * the token it carried.
 */
function runPolicy(env: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), 'policy-as-bot-'));
  try {
    const log = join(dir, 'calls.log');
    const stub = join(dir, 'stub.mjs');
    const scopes = readFileSync('site-agents/scopes.json', 'utf8');
    writeFileSync(
      stub,
      `import { appendFileSync } from 'node:fs';
const scopes = ${JSON.stringify(scopes)};
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(url);
  const method = init.method ?? 'GET';
  const auth = init.headers?.authorization ?? '';
  const json = (data) => new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } });
  if (method !== 'GET' && u.pathname !== '/graphql') {
    appendFileSync(${JSON.stringify(log)}, JSON.stringify({ method, path: u.pathname, auth, body: JSON.parse(init.body) }) + '\\n');
    return json({});
  }
  const p = u.pathname.replace('/repos/owner/repo', '');
  if (p === '/graphql') return json({ data: { repository: { pullRequest: { closingIssuesReferences: { nodes: [] } } } } });
  if (p === '/pulls/7') return json({ head: { sha: 'abc123', ref: 'no-ticket' }, base: { sha: 'def456', ref: 'main' }, user: { login: 'chesamel-bot[bot]' }, body: '' });
  if (p === '/pulls/7/files') return json(u.searchParams.get('page') === '1' ? [{ filename: 'AGENTS.md', status: 'modified' }] : []);
  if (p === '/contents/site-agents/scopes.json') return new Response(scopes, { status: 200, headers: { 'content-type': 'application/vnd.github.raw+json' } });
  return json([]);
};
`,
    );
    const res = spawnSync(process.execPath, ['--import', stub, resolve('.github/policy/run.ts')], {
      env: { PATH: process.env.PATH, GITHUB_REPOSITORY: 'owner/repo', PR_NUMBER: '7', ...env },
      encoding: 'utf8',
    });
    let calls: { method: string; path: string; auth: string; body: Record<string, unknown> }[] = [];
    try {
      calls = readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
    } catch {
      calls = [];
    }
    return { status: res.status, out: `${res.stdout}${res.stderr}`, calls };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test.describe('run.ts posts the check with the App token (#377)', () => {
  test("the Policy check carries CHECK_TOKEN; the comment keeps GITHUB_TOKEN", () => {
    const { status, out, calls } = runPolicy({ GITHUB_TOKEN: 'actions-token', CHECK_TOKEN: 'app-token' });
    expect(status, out).toBe(0);
    const check = calls.find((c) => c.path === '/repos/owner/repo/check-runs');
    expect(check?.auth).toBe('Bearer app-token');
    expect(check?.body).toMatchObject({ name: 'Policy check', head_sha: 'abc123', status: 'completed', conclusion: 'failure' });
    const comment = calls.find((c) => c.path === '/repos/owner/repo/issues/7/comments');
    expect(comment?.auth).toBe('Bearer actions-token');
    expect(calls).toHaveLength(2);
  });

  test('without CHECK_TOKEN it posts nothing and fails', () => {
    const { status, out, calls } = runPolicy({ GITHUB_TOKEN: 'actions-token' });
    expect(status).not.toBe(0);
    expect(out).toContain('CHECK_TOKEN');
    expect(calls).toEqual([]);
  });

  test('a dry run needs no CHECK_TOKEN and posts nothing', () => {
    const { status, out, calls } = runPolicy({ GITHUB_TOKEN: 'actions-token', DRY_RUN: '1' });
    expect(status, out).toBe(0);
    expect(calls).toEqual([]);
  });
});
