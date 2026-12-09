import { test, expect } from '@playwright/test';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { checkBranch, deploymentGate, gateComment, prProblem } from '../.github/agents/harness-push-rules';

// #630 (ADR-0013 decision 2): the Harness Developer's push step mints
// chesamel-maintainer's key only while the `agents` environment allows `main`
// alone. It reads the environment's deployment branches first: anything else
// stops with needs-human; a token that can't read them stops with needs-info.

const ok = { status: 200 };
const mainOnlyEnv = { ...ok, body: { name: 'agents', deployment_branch_policy: { protected_branches: false, custom_branch_policies: true } } };
const policies = (...branch_policies: { name: string; type?: string }[]) => ({ ...ok, body: { total_count: branch_policies.length, branch_policies } });
const MAIN = { name: 'main', type: 'branch' };

test('deployment gate: main alone, as a branch, lets the key be minted', () => {
  expect(deploymentGate(mainOnlyEnv, policies(MAIN))).toEqual({ ok: true });
});

test('deployment gate: any other setting stops with needs-human', () => {
  const human = (env: Parameters<typeof deploymentGate>[0], p: Parameters<typeof deploymentGate>[1]) => {
    const r = deploymentGate(env, p);
    expect(r).toMatchObject({ stop: 'needs-human' });
    return r;
  };
  // No rule: every branch may use the environment.
  human({ ...ok, body: { name: 'agents', deployment_branch_policy: null } }, policies(MAIN));
  // Protected branches: any branch someone protects later.
  human({ ...ok, body: { name: 'agents', deployment_branch_policy: { protected_branches: true, custom_branch_policies: false } } }, policies());
  human(mainOnlyEnv, policies(MAIN, { name: 'release', type: 'branch' }));
  human(mainOnlyEnv, policies({ name: 'main', type: 'tag' }));
  human(mainOnlyEnv, policies({ name: 'ma*', type: 'branch' }));
  human(mainOnlyEnv, policies());
});

test('deployment gate: a token that cannot read the setting stops with needs-info, never mints', () => {
  for (const status of [401, 403, 404]) {
    expect(deploymentGate({ status }, policies(MAIN))).toMatchObject({ stop: 'needs-info' });
    expect(deploymentGate(mainOnlyEnv, { status })).toMatchObject({ stop: 'needs-info' });
  }
  // Any other answer is no answer: never mint on it.
  expect(deploymentGate({ status: 502 }, policies(MAIN))).toMatchObject({ stop: 'needs-human' });
});

test('the stop comment: a question names its audience; both @mention the Project Manager', () => {
  const info = gateComment({ stop: 'needs-info', why: 'GET …: 403' }, 'https://run');
  expect(info.split('\n')[0]).toBe('Audience: Project Manager');
  expect(info).toContain('@JagpalSinghKooner');
  expect(info).toContain('https://run');
  const human = gateComment({ stop: 'needs-human', why: 'two branches' }, 'https://run');
  expect(human).toContain('@JagpalSinghKooner');
  expect(human).toContain('two branches');
  expect(human).not.toContain('Audience:');
});

test('the branch: <ticket>-<slug>, never main or another ticket’s', () => {
  expect(checkBranch('630-harness-developer', 630)).toBeNull();
  for (const bad of ['main', '631-other', '630', '630-', '630-Upper', '630-a/b', 'x630-a', '630-a..b', '']) {
    expect(checkBranch(bad, 630), bad).not.toBeNull();
  }
});

test('the pull request files: a title, and a body with its Ticket line and a Handoff', () => {
  const body = 'Ticket: #630\n\nWhat changed.\n\n## Follow-ups\n\nNone\n\n## Handoff\n\n**Landed:** x';
  expect(prProblem('Harness Developer Role (#630)', body, 630)).toBeNull();
  expect(prProblem('', body, 630)).toContain('title');
  expect(prProblem('t', body.replace('Ticket: #630', 'Ticket: #631'), 630)).toContain('Ticket: #630');
  expect(prProblem('t', body.replace('## Handoff', '## Notes'), 630)).toContain('## Handoff');
});

// The work job bundles the model's commits; the push job, in a fresh checkout
// of main, pushes them without force. Run against a local bare repository.
// Every builder Role's since #1161 (builder-push.ts).
test.describe('bundle and push, against a local origin', () => {
  const script = resolve('.github/agents/builder-push.ts');
  let root: string;
  let origin: string;
  const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  // Reads the bare origin by --git-dir, never by running inside it: a runner
  // with safe.bareRepository=explicit refuses git run in a bare repository.
  const bare = (...args: string[]) => git(root, `--git-dir=${origin}`, ...args);
  const run = (cwd: string, cmd: string, env: Record<string, string>) => {
    const out = join(root, `out-${Math.random()}`);
    writeFileSync(out, '');
    const r = spawnSync(process.execPath, [script, cmd], { cwd, encoding: 'utf8', env: { ...process.env, GITHUB_OUTPUT: out, ...env } });
    const outputs = Object.fromEntries(readFileSync(out, 'utf8').split('\n').filter(Boolean).map((l) => l.split(/=(.*)/s).slice(0, 2)));
    return { status: r.status, stderr: r.stderr, stdout: r.stdout, outputs };
  };
  const clone = (name: string) => {
    const dir = join(root, name);
    git(root, 'clone', '-q', origin, dir);
    git(dir, 'config', 'user.name', 'chesamel-bot[bot]');
    git(dir, 'config', 'user.email', 'bot@example.com');
    return dir;
  };
  const commit = (dir: string, file: string, text: string) => {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), text);
    git(dir, 'add', '-A');
    git(dir, 'commit', '-qm', `${file} (#630)`);
  };

  test.beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'harness-push-'));
    origin = join(root, 'origin.git');
    git(root, 'init', '-q', '--bare', '-b', 'main', origin);
    const seed = clone('seed');
    commit(seed, 'README.md', 'seed\n');
    git(seed, 'push', '-q', 'origin', 'HEAD:main');
  });
  test.afterEach(() => rmSync(root, { recursive: true, force: true }));

  test('a build: the new branch is bundled, pushed by the push job, and main is untouched', () => {
    const work = clone('work');
    git(work, 'checkout', '-qb', '630-harness-developer');
    commit(work, '.github/workflows/x.yml', 'name: X\n');
    const b = run(work, 'bundle', { TICKET: '630', MODE: 'build' });
    expect(b.status, b.stderr).toBe(0);
    expect(b.outputs).toMatchObject({ push: 'yes', branch: '630-harness-developer' });
    expect(existsSync(join(work, '.site-agent/push.bundle'))).toBe(true);

    const main = clone('push');
    const p = run(main, 'push', { TICKET: '630', BRANCH: '630-harness-developer', BUNDLE: join(work, '.site-agent/push.bundle'), PUSH_URL: origin });
    expect(p.status, p.stderr).toBe(0);
    expect(bare('log', '--format=%s', '630-harness-developer')).toContain('.github/workflows/x.yml (#630)');
    expect(bare('log', '--format=%s', 'main')).not.toContain('x.yml');
  });

  test('nothing to push: a build that stopped on main, or a branch with no new commits', () => {
    const work = clone('work');
    expect(run(work, 'bundle', { TICKET: '630', MODE: 'build' }).outputs).toMatchObject({ push: 'no' });
    git(work, 'checkout', '-qb', '630-empty');
    expect(run(work, 'bundle', { TICKET: '630', MODE: 'build' }).outputs).toMatchObject({ push: 'no' });
  });

  test('a build on a branch that isn’t the ticket’s is never bundled', () => {
    const work = clone('work');
    git(work, 'checkout', '-qb', '631-other');
    commit(work, 'a.txt', 'a\n');
    const b = run(work, 'bundle', { TICKET: '630', MODE: 'build' });
    expect(b.outputs).toMatchObject({ push: 'no' });
    expect(existsSync(join(work, '.site-agent/push.bundle'))).toBe(false);
  });

  test('a fix: only the new commits on the pull request’s branch, pushed as a fast-forward', () => {
    const first = clone('first');
    git(first, 'checkout', '-qb', '630-harness-developer');
    commit(first, 'a.txt', 'a\n');
    git(first, 'push', '-q', 'origin', '630-harness-developer');

    const work = clone('work');
    git(work, 'checkout', '-q', '630-harness-developer');
    commit(work, 'b.txt', 'b\n');
    const b = run(work, 'bundle', { TICKET: '630', MODE: 'fix', BRANCH: '630-harness-developer' });
    expect(b.outputs).toMatchObject({ push: 'yes', branch: '630-harness-developer' });

    const main = clone('push');
    const p = run(main, 'push', { TICKET: '630', BRANCH: '630-harness-developer', BUNDLE: join(work, '.site-agent/push.bundle'), PUSH_URL: origin });
    expect(p.status, p.stderr).toBe(0);
    expect(bare('log', '--format=%s', '630-harness-developer').split('\n')).toEqual(['b.txt (#630)', 'a.txt (#630)', 'README.md (#630)']);
  });

  test('never a force-push: a branch that moved on meanwhile refuses the bundle', () => {
    const work = clone('work');
    git(work, 'checkout', '-qb', '630-harness-developer');
    commit(work, 'a.txt', 'a\n');
    const b = run(work, 'bundle', { TICKET: '630', MODE: 'build' });
    expect(b.outputs.push).toBe('yes');

    const other = clone('other');
    git(other, 'checkout', '-qb', '630-harness-developer');
    commit(other, 'c.txt', 'c\n');
    git(other, 'push', '-q', 'origin', '630-harness-developer');
    const before = bare('rev-parse', '630-harness-developer');

    const main = clone('push');
    const p = run(main, 'push', { TICKET: '630', BRANCH: '630-harness-developer', BUNDLE: join(work, '.site-agent/push.bundle'), PUSH_URL: origin });
    expect(p.status).not.toBe(0);
    expect(p.stderr).toContain('fast-forward');
    expect(bare('rev-parse', '630-harness-developer')).toBe(before);
  });

  test('the push job checks the branch name again and never pushes main', () => {
    const main = clone('push');
    const p = run(main, 'push', { TICKET: '630', BRANCH: 'main', BUNDLE: join(root, 'none.bundle'), PUSH_URL: origin });
    expect(p.status).not.toBe(0);
    expect(p.stderr).toContain('630-<slug>');
  });
});
