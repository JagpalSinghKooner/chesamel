import { test, expect } from '@playwright/test';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parse } from 'yaml';
import { isPng, linkShots, MAX_TEXT, OUTBOX, outboxPlan, shotNameProblem, shotUrl, stopLabel, type Outbox } from '../.github/agents/builder-push-rules';
import { roleTools } from '../.github/agents/engine';

// #1161 (ADR-0019 decision 4): every builder Role's model runs with a
// read-only token. It leaves its writes as files in .site-agent/, and a push
// job with no model in it pushes the branch and does only what those files ask
// on the run's own pull request and ticket.

const BUILDERS = ['developer', 'content-writer', 'seo-specialist', 'harness-developer'] as const;
const WORKFLOW = (role: string) => `.github/workflows/role-${role}.yml`;
const BODY = 'Ticket: #1161\n\nWhat changed.\n\n## Follow-ups\n\nNone\n\n## Handoff\n\n**Landed:** x';
const box = (o: Partial<Outbox>): Outbox => ({ mode: 'build', ticket: 1161, pr: null, pushed: true, title: null, body: null, stop: null, comment: null, shots: [], ...o });

test('a build opens its pull request from the title and body once the branch is pushed', () => {
  const plan = outboxPlan(box({ title: 'Read-only builders (#1161)\nignored', body: BODY }));
  expect(plan.problems).toEqual([]);
  expect(plan.open).toEqual({ title: 'Read-only builders (#1161)', body: BODY });
  expect(plan.body).toBeUndefined();
});

test('a build with no branch pushed opens nothing, and a pushed one needs its Ticket line and Handoff', () => {
  expect(outboxPlan(box({ pushed: false, title: 't', body: BODY })).open).toBeUndefined();
  expect(outboxPlan(box({ title: 't', body: BODY.replace('## Handoff', '## Notes') })).problems.join()).toContain('## Handoff');
  expect(outboxPlan(box({ title: '', body: BODY })).problems.join()).toContain('title');
  expect(outboxPlan(box({})).problems).not.toEqual([]);
});

test('a build that stopped after committing, with no pull request files, opens none and stops', () => {
  const plan = outboxPlan(box({ stop: 'needs-human\n', comment: '@JagpalSinghKooner, the screenshots step failed.' }));
  expect(plan.problems).toEqual([]);
  expect(plan.open).toBeUndefined();
  expect(plan.label).toBe('needs-human');
  expect(plan.comment).toContain('screenshots step failed');
});

test('a fix or rebase replaces its own pull request’s body, never an empty one, never with no pull request', () => {
  expect(outboxPlan(box({ mode: 'fix', pr: 1200, body: BODY })).body).toBe(BODY);
  expect(outboxPlan(box({ mode: 'rebase', pr: 1200, body: BODY })).body).toBe(BODY);
  expect(outboxPlan(box({ mode: 'fix', pr: 1200 })).body).toBeUndefined();
  expect(outboxPlan(box({ mode: 'fix', pr: 1200, body: '  \n' })).problems.join()).toContain('empty');
  expect(outboxPlan(box({ mode: 'fix', pr: null, body: BODY })).problems.join()).toContain('no pull request');
  // A fix never opens a pull request, whatever title it leaves.
  expect(outboxPlan(box({ mode: 'fix', pr: 1200, title: 't', body: BODY })).open).toBeUndefined();
});

test('a stop is needs-info or needs-human, nothing else', () => {
  expect(stopLabel('needs-info\n')).toEqual({ label: 'needs-info' });
  expect(stopLabel(' needs-human ')).toEqual({ label: 'needs-human' });
  for (const bad of ['ready-for-agent', 'needs-info needs-human', 'in-progress', '']) expect('problem' in stopLabel(bad), bad).toBe(true);
  const plan = outboxPlan(box({ pushed: false, stop: 'ready-for-agent', comment: 'x' }));
  expect(plan.problems.join()).toContain('ready-for-agent');
  expect(plan.label).toBeUndefined();
});

test('a body or comment over GitHub’s limit is refused, and an empty comment posts nothing', () => {
  const huge = `${BODY}\n${'x'.repeat(MAX_TEXT)}`;
  expect(outboxPlan(box({ title: 't', body: huge })).problems.join()).toContain('characters');
  expect(outboxPlan(box({ pushed: false, comment: 'y'.repeat(MAX_TEXT + 1) })).problems.join()).toContain('characters');
  expect(outboxPlan(box({ pushed: false, comment: '\n' })).comment).toBeUndefined();
});

test('screenshots: plain PNG names, only with a pull request to show them in', () => {
  expect(shotNameProblem('home_1440.png')).toBeNull();
  expect(shotNameProblem('about-us.390.png')).toBeNull();
  for (const bad of ['../x.png', 'a/b.png', '.hidden.png', 'x.jpg', 'x .png', 'x..png']) expect(shotNameProblem(bad), bad).not.toBeNull();
  expect(outboxPlan(box({ title: 't', body: BODY, shots: ['home_1440.png'] })).shots).toEqual(['home_1440.png']);
  expect(outboxPlan(box({ pushed: false, shots: ['home_1440.png'] })).problems.join()).toContain('no pull request');
  expect(outboxPlan(box({ mode: 'fix', pr: 7, shots: ['home_1440.png'] })).problems).toEqual([]);
  expect(isPng(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe(true);
  expect(isPng(Buffer.from('not a png at all'))).toBe(false);
});

test('screenshot links point at the screenshots branch, and only for pushed files', () => {
  const body = '![home 1440](screenshots/home_1440.png) ![x](./screenshots/home_390.png) ![y](screenshots/other.png) [doc](docs/a.md)';
  const out = linkShots(body, 'o/r', 42, ['home_1440.png', 'home_390.png']);
  expect(out).toContain(`![home 1440](${shotUrl('o/r', 42, 'home_1440.png')})`);
  expect(out).toContain(`![x](${shotUrl('o/r', 42, 'home_390.png')})`);
  expect(out).toContain('![y](screenshots/other.png)');
  expect(out).toContain('[doc](docs/a.md)');
  expect(shotUrl('o/r', 42, 'a.png')).toBe('https://raw.githubusercontent.com/o/r/screenshots/pr-42/a.png');
});

test('no builder model may write on GitHub: no gh write, no git push, and npm ci without scripts', () => {
  for (const role of BUILDERS) {
    const { allowed, banned } = roleTools(role, 1161);
    expect(allowed.filter((a) => /^Bash\(gh /.test(a)), role).toEqual([]);
    for (const b of ['Bash(git push:*)', 'Bash(gh pr create:*)', 'Bash(gh pr edit:*)', 'Bash(gh issue comment:*)', 'Bash(gh issue edit:*)']) expect(banned, `${role} ${b}`).toContain(b);
    expect(allowed).toContain('Bash(npm ci --ignore-scripts)');
    expect(allowed).not.toContain('Bash(npm ci)');
  }
});

type Step = { id?: string; name?: string; uses?: string; run?: string; if?: string; env?: Record<string, string>; with?: Record<string, unknown> };
type Job = { needs?: string | string[]; if?: string; permissions?: Record<string, string>; environment?: string; steps: Step[]; outputs?: Record<string, string> };

for (const role of BUILDERS) {
  test(`${role}: the model's job holds no write token, in its environment or in .git/config`, () => {
    const text = readFileSync(WORKFLOW(role), 'utf8');
    const work = (parse(text).jobs as Record<string, Job>).work;
    // Its own token is read-only, and nothing in it mints an App token (no App key in the job).
    for (const [scope, level] of Object.entries(work.permissions ?? {})) expect(level, `${role} work ${scope}`).toBe('read');
    expect(work.steps.some((s) => s.uses?.startsWith('actions/create-github-app-token')), role).toBe(false);
    expect(JSON.stringify(work)).not.toMatch(/PRIVATE_KEY|APP_ID|steps\.token\.outputs/);
    // Every checkout keeps no credentials.
    for (const s of work.steps.filter((s) => s.uses?.startsWith('actions/checkout'))) expect(s.with?.['persist-credentials'], `${role} ${JSON.stringify(s.with)}`).toBe(false);
    // The model step: the job's read-only token, and no GH_TOKEN.
    const model = work.steps.find((s) => s.id === 'claude')!;
    expect(model.with?.github_token).toBe('${{ github.token }}');
    expect(model.env?.GH_TOKEN).toBeUndefined();
    // Installs run no package scripts.
    const install = work.steps.find((s) => s.name === 'Install')!;
    expect(install.run).toContain('npm ci --ignore-scripts');
    expect(install.run).not.toMatch(/npm ci(?! --ignore-scripts)/);
  });

  test(`${role}: the push job, with no model, pushes the bundle and applies the run's files`, () => {
    const jobs = parse(readFileSync(WORKFLOW(role), 'utf8')).jobs as Record<string, Job>;
    const work = jobs.work;
    expect(work.outputs).toMatchObject({ push: '${{ steps.bundle.outputs.push }}', outbox: '${{ steps.bundle.outputs.outbox }}', branch: '${{ steps.bundle.outputs.branch }}' });
    const bundle = work.steps.find((s) => s.id === 'bundle')!;
    expect(bundle.run).toBe('node .run-summary/.github/agents/builder-push.ts bundle');
    const upload = work.steps.find((s) => s.uses?.startsWith('actions/upload-artifact') && s.with?.name === 'builder-push-${{ inputs.ticket }}')!;
    for (const f of Object.values(OUTBOX)) expect(String(upload.with?.path), f).toContain(`.site-agent/${f}`);

    const push = jobs.push;
    expect(push.needs).toBe('work');
    expect(push.if).toBe("needs.work.result == 'success' && (needs.work.outputs.push == 'yes' || needs.work.outputs.outbox == 'yes')");
    expect(push.steps.some((s) => s.uses?.startsWith('anthropics/'))).toBe(false);
    const ids = push.steps.map((s) => s.id ?? s.name ?? s.uses ?? '');
    const pushStep = push.steps.find((s) => s.run === 'node .github/agents/builder-push.ts push')!;
    const outbox = push.steps.find((s) => s.run === 'node .github/agents/builder-push.ts outbox')!;
    expect(ids.indexOf(outbox.id!)).toBeGreaterThan(ids.indexOf(pushStep.id!));
    expect(outbox.env).toMatchObject({ GITHUB_TOKEN: '${{ steps.token.outputs.token }}', TICKET: '${{ inputs.ticket }}', MODE: '${{ inputs.mode }}', PR_NUMBER: '${{ needs.work.outputs.pr }}', PUSHED: '${{ steps.push.outputs.pushed }}' });
    expect(push.steps.some((s) => s.if === 'failure()')).toBe(true);
    // The Report job and the rebase mark read what the push job did.
    expect(jobs.report.needs).toEqual(['work', 'push']);
    expect(jobs['mark-rebase'].needs).toEqual(['work', 'push']);
    expect(jobs['mark-rebase'].if).toContain("needs.push.result == 'success'");
  });
}

test('the three site builders push with chesamel-bot’s token, fast-forward only', () => {
  for (const role of ['developer', 'content-writer', 'seo-specialist']) {
    const push = (parse(readFileSync(WORKFLOW(role), 'utf8')).jobs as Record<string, Job>).push;
    const step = push.steps.find((s) => s.run === 'node .github/agents/builder-push.ts push')!;
    expect(step.if).toBe("needs.work.outputs.push == 'yes'");
    expect(step.env?.PUSH_URL).toBe('https://x-access-token:${{ steps.token.outputs.token }}@github.com/${{ github.repository }}.git');
    const token = push.steps.find((s) => s.id === 'token')!;
    expect(token.with).toMatchObject({ 'permission-contents': 'write', 'permission-issues': 'write', 'permission-pull-requests': 'write' });
    expect(JSON.stringify(token.with)).not.toContain('workflows');
  }
});

// mark-rebase.ts names the Role from ROLE, else the Developer: the Content
// Writer's and SEO Specialist's Rebase check must keep naming their own Role.
test('the rebase mark names the Content Writer and the SEO Specialist, as on main', () => {
  for (const role of ['content-writer', 'seo-specialist']) {
    const mark = (parse(readFileSync(WORKFLOW(role), 'utf8')).jobs as Record<string, Job>)['mark-rebase'];
    const step = mark.steps.find((s) => s.run === 'node .github/agents/mark-rebase.ts')!;
    expect(step.env?.ROLE).toBe(role);
  }
});

// The bundle step names what the push job has to do, run against a scratch repository.
test('bundle: outbox=yes when the model left a stop, a body or screenshots, even with nothing to push', () => {
  const root = mkdtempSync(join(tmpdir(), 'builder-push-'));
  try {
    const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    git('init', '-q', '-b', 'main');
    git('-c', 'user.name=x', '-c', 'user.email=x@example.com', 'commit', '-q', '--allow-empty', '-m', 'seed');
    const run = () => {
      const out = join(root, `out-${Math.random()}`);
      writeFileSync(out, '');
      const r = spawnSync(process.execPath, [resolve('.github/agents/builder-push.ts'), 'bundle'], { cwd: root, encoding: 'utf8', env: { ...process.env, GITHUB_OUTPUT: out, TICKET: '1161', MODE: 'build' } });
      expect(r.status, r.stderr).toBe(0);
      return Object.fromEntries(readFileSync(out, 'utf8').split('\n').filter(Boolean).map((l) => l.split(/=(.*)/s).slice(0, 2)));
    };
    expect(run()).toMatchObject({ outbox: 'no', push: 'no' });
    mkdirSync(join(root, '.site-agent'));
    writeFileSync(join(root, '.site-agent', OUTBOX.stop), 'needs-info\n');
    expect(run()).toMatchObject({ outbox: 'yes', push: 'no' });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
