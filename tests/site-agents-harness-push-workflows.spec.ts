import { test, expect } from '@playwright/test';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { parse } from 'yaml';
import { BRANCH_CODE_TRIGGERS, bundleWorkflowFiles, newWriteGrants, refusalWhy, workflowRefusals } from '../.github/agents/harness-push-workflows';
import { gateComment } from '../.github/agents/harness-push-rules';

// #651 (follow-up from #630): chesamel-maintainer pushes the Harness
// Developer's branch, and a push by an App token starts workflows, so a
// workflow running on the branch's own code (push or pull_request, and since
// #692 create, delete, pull_request_review, pull_request_review_comment and
// merge_group) runs before
// the Project Manager's review. The push job refuses a bundle in which such a
// file grants itself a write main's copy of the same file doesn't.

const PR = 'on:\n  pull_request:\n';
const wf = (on: string, perms = '', jobPerms = '') =>
  `name: X\n${on}${perms ? `permissions:\n${perms}` : ''}jobs:\n  a:\n    runs-on: ubuntu-latest\n${jobPerms ? `    permissions:\n${jobPerms}` : ''}    steps:\n      - run: echo hi\n`;
const P = '.github/workflows/x.yml';

test('a new write grant on a pull_request workflow is refused', () => {
  const main = wf(PR, '  contents: read\n');
  const branch = wf(PR, '  contents: write\n');
  expect(newWriteGrants({ path: P, branch, main })).toEqual({ path: P, grants: ['contents'] });
});

test('a grant at job level counts the same as one at workflow level', () => {
  expect(newWriteGrants({ path: P, branch: wf(PR, '', '      issues: write\n'), main: wf(PR) })).toEqual({ path: P, grants: ['issues'] });
});

test('a push trigger, in each of on:’s shapes, counts as running on the branch’s own code', () => {
  for (const on of ['on: push\n', 'on: [workflow_dispatch, push]\n', 'on:\n  push:\n    branches: [main]\n']) {
    expect(newWriteGrants({ path: P, branch: wf(on, '  contents: write\n'), main: null }), on).toEqual({ path: P, grants: ['contents'] });
  }
});

// #692: the Project Manager settled that these triggers count too, with a test
// for each, in each of on:'s three shapes.
for (const trigger of ['create', 'delete', 'pull_request_review', 'pull_request_review_comment', 'merge_group']) {
  test(`a ${trigger} trigger counts as running on the branch’s own code`, () => {
    for (const on of [`on: ${trigger}\n`, `on: [workflow_dispatch, ${trigger}]\n`, `on:\n  ${trigger}:\n    types: [x]\n`]) {
      expect(newWriteGrants({ path: P, branch: wf(on, '  contents: write\n'), main: null }), on).toEqual({ path: P, grants: ['contents'] });
      expect(newWriteGrants({ path: P, branch: wf(on, '', '      issues: write\n'), main: wf(on) }), on).toEqual({ path: P, grants: ['issues'] });
      expect(newWriteGrants({ path: P, branch: wf(on, '  contents: write\n'), main: wf(on, '  contents: write\n') }), on).toBeNull();
    }
  });
}

test('the triggers that run on the branch’s own code are exactly the settled seven', () => {
  expect([...BRANCH_CODE_TRIGGERS].sort()).toEqual(['create', 'delete', 'merge_group', 'pull_request', 'pull_request_review', 'pull_request_review_comment', 'push']);
});

test('an unchanged grant is allowed', () => {
  const same = wf(PR, '  contents: write\n', '      pull-requests: write\n');
  expect(newWriteGrants({ path: P, branch: same, main: same })).toBeNull();
  // Moved from the workflow to a job: still a grant main's copy gives.
  expect(newWriteGrants({ path: P, branch: wf(PR, '', '      contents: write\n'), main: wf(PR, '  contents: write\n') })).toBeNull();
});

// #693 (follow-up from #651): main's grants count only for the triggers main's
// copy already has. A branch that adds a trigger running on its own code (any of
// BRANCH_CODE_TRIGGERS, #692) to a file that grants writes is refused, since
// those writes now run before the Project Manager's review.
test('adding a pull_request or push trigger to a main workflow that already grants writes is refused', () => {
  const main = wf('on: workflow_dispatch\n', '  contents: write\n');
  expect(newWriteGrants({ path: P, branch: wf('on: [workflow_dispatch, pull_request]\n', '  contents: write\n'), main })).toEqual({ path: P, grants: ['contents'], triggers: ['pull_request'] });
  expect(newWriteGrants({ path: P, branch: wf('on:\n  workflow_dispatch:\n  push:\n', '', '      contents: write\n'), main })).toEqual({ path: P, grants: ['contents'], triggers: ['push'] });
  // write-all on main covers nothing once a trigger is added.
  const mainAll = `name: X\non: workflow_dispatch\npermissions: write-all\njobs: {}\n`;
  expect(newWriteGrants({ path: P, branch: `name: X\non: [workflow_dispatch, push]\npermissions: write-all\njobs: {}\n`, main: mainAll })).toEqual({ path: P, grants: ['write-all'], triggers: ['push'] });
});

test('every branch-code trigger counts when added, even beside one main already has', () => {
  for (const trigger of BRANCH_CODE_TRIGGERS.filter((t) => t !== 'push')) {
    const main = wf('on: push\n', '  issues: write\n');
    expect(newWriteGrants({ path: P, branch: wf(`on: [push, ${trigger}]\n`, '  issues: write\n'), main }), trigger).toEqual({ path: P, grants: ['issues'], triggers: [trigger] });
  }
});

test('an added trigger on a workflow that grants no writes, or a trigger main already has, is allowed', () => {
  expect(newWriteGrants({ path: P, branch: wf('on: [workflow_dispatch, pull_request]\n', '  contents: read\n'), main: wf('on: workflow_dispatch\n', '  contents: read\n') })).toBeNull();
  // Same triggers in another shape: nothing added.
  expect(newWriteGrants({ path: P, branch: wf('on:\n  pull_request:\n    types: [opened]\n', '  contents: write\n'), main: wf('on: pull_request\n', '  contents: write\n') })).toBeNull();
  // Dropping a trigger adds nothing.
  expect(newWriteGrants({ path: P, branch: wf('on: push\n', '  contents: write\n'), main: wf('on: [push, pull_request]\n', '  contents: write\n') })).toBeNull();
});

test('the stop comment names an added trigger', () => {
  const why = refusalWhy([{ path: P, grants: ['contents'], triggers: ['pull_request'] }]);
  expect(why).toContain('`.github/workflows/x.yml`');
  expect(why).toContain('`pull_request`');
  expect(why).toContain('`contents: write`');
  expect(why).toContain('Nothing is pushed');
});

// #1187: a new write grant is refused whatever the file's triggers.
test('pull_request_target and workflow_dispatch only files are refused for a new write grant too (#1187)', () => {
  for (const on of ['on:\n  pull_request_target:\n', 'on:\n  workflow_dispatch:\n', 'on: [pull_request_target, workflow_dispatch, repository_dispatch]\n']) {
    expect(newWriteGrants({ path: P, branch: wf(on, '  contents: write\n'), main: null }), on).toEqual({ path: P, grants: ['contents'] });
  }
});

test('read-only grants are allowed', () => {
  expect(newWriteGrants({ path: P, branch: wf(PR, '  contents: read\n  actions: read\n', '      issues: none\n'), main: null })).toBeNull();
  expect(newWriteGrants({ path: P, branch: `name: X\n${PR}permissions: read-all\njobs: {}\n`, main: null })).toBeNull();
  expect(newWriteGrants({ path: P, branch: `name: X\n${PR}permissions: {}\njobs: {}\n`, main: null })).toBeNull();
});

test('a new file with a write grant is refused, write-all included', () => {
  expect(newWriteGrants({ path: P, branch: wf(PR, '  contents: write\n  issues: write\n'), main: null })).toEqual({ path: P, grants: ['contents', 'issues'] });
  expect(newWriteGrants({ path: P, branch: `name: X\n${PR}permissions: write-all\njobs: {}\n`, main: null })).toEqual({ path: P, grants: ['write-all'] });
  // write-all on the branch is new unless main's copy grants write-all too.
  expect(newWriteGrants({ path: P, branch: `name: X\n${PR}permissions: write-all\njobs: {}\n`, main: wf(PR, '  contents: write\n') })).toEqual({ path: P, grants: ['write-all'] });
  expect(newWriteGrants({ path: P, branch: wf(PR, '  contents: write\n'), main: `name: X\n${PR}permissions: write-all\njobs: {}\n` })).toBeNull();
});

test('a grant can’t hide: merge keys are read, a YAML 1.1 `on` still counts, an unreadable file is refused', () => {
  const merged = `name: X\n${PR}x-perms: &p\n  contents: write\npermissions:\n  <<: *p\njobs: {}\n`;
  expect(newWriteGrants({ path: P, branch: merged, main: null })).toEqual({ path: P, grants: ['contents'] });
  const yaml11 = `%YAML 1.1\n---\nname: X\non: push\npermissions:\n  contents: write\njobs: {}\n`;
  expect(newWriteGrants({ path: P, branch: yaml11, main: null })).toEqual({ path: P, grants: ['contents'] });
  expect(newWriteGrants({ path: P, branch: `${PR}permissions:\n  contents: read\npermissions:\n  contents: write\n`, main: null })).toMatchObject({ path: P, unreadable: expect.any(String) });
  expect(newWriteGrants({ path: P, branch: 'on: push\n  bad: [\n', main: null })).toMatchObject({ unreadable: expect.any(String) });
  expect(newWriteGrants({ path: P, branch: '', main: null })).toMatchObject({ unreadable: expect.any(String) });
});

test('the stop comment names each file and permission, and @mentions the Project Manager', () => {
  const refusals = workflowRefusals([
    { path: '.github/workflows/a.yml', branch: wf(PR, '  contents: write\n'), main: null },
    { path: '.github/workflows/b.yml', branch: wf(PR), main: null },
    { path: '.github/workflows/c.yml', branch: `name: X\non: push\npermissions: write-all\njobs: {}\n`, main: null },
  ]);
  expect(refusals.map((r) => r.path)).toEqual(['.github/workflows/a.yml', '.github/workflows/c.yml']);
  const body = gateComment({ stop: 'needs-human', why: refusalWhy(refusals) }, 'https://run');
  expect(body).toContain('@JagpalSinghKooner');
  expect(body).toContain('`.github/workflows/a.yml`');
  expect(body).toContain('`contents: write`');
  expect(body).toContain('`.github/workflows/c.yml`');
  expect(body).toContain('`write-all`');
  expect(body).toContain('Nothing is pushed');
  expect(body).toContain('https://run');
});

// Every workflow on main today passes against itself: the check never stops a
// bundle that leaves main's workflows as they are.
test('main’s own workflows, unchanged, are never refused', () => {
  const files = execFileSync('git', ['ls-files', '-z', '--', '.github/workflows'], { encoding: 'utf8' })
    .split('\0')
    .filter((p) => /\.ya?ml$/.test(p));
  expect(files.length).toBeGreaterThan(5);
  for (const path of files) {
    const text = readFileSync(resolve(path), 'utf8');
    expect(newWriteGrants({ path, branch: text, main: text }), path).toBeNull();
  }
});

// The push job: the check runs after the deployment gate and before the key
// is minted, and every later step waits for it.
test('the push job runs the check before chesamel-maintainer’s key is minted', () => {
  const push = parse(readFileSync(resolve('.github/workflows/role-harness-developer.yml'), 'utf8')).jobs.push;
  const ids: string[] = push.steps.map((s: { id?: string; name?: string }) => s.id ?? s.name);
  const step = push.steps[ids.indexOf('workflows')];
  expect(step.run).toBe('node .github/agents/harness-push.ts workflows');
  expect(step.if).toBe("steps.gate.outputs.ok == 'true'");
  expect(step.env).toMatchObject({ GITHUB_TOKEN: '${{ steps.token.outputs.token }}', BRANCH: '${{ needs.work.outputs.branch }}' });
  const install = push.steps.findIndex((s: { run?: string }) => s.run?.startsWith('npm ci'));
  expect(install).toBeGreaterThan(ids.indexOf('gate'));
  expect(install).toBeLessThan(ids.indexOf('workflows'));
  expect(ids.indexOf('workflows')).toBeLessThan(ids.indexOf('maintainer'));
  for (const s of push.steps as { id?: string; run?: string; if?: string }[]) {
    if (s.id === 'maintainer' || s.run === 'node .github/agents/harness-push.ts push' || s.run === 'node .github/agents/harness-push.ts open-pr')
      expect(s.if, s.id ?? s.run).toContain("steps.workflows.outputs.ok == 'true'");
  }
  // `bundle` runs beside the model's node_modules: it must never load the reader.
  const script = readFileSync(resolve('.github/agents/harness-push.ts'), 'utf8');
  expect(script).not.toMatch(/^import .*harness-push-workflows/m);
  expect(readFileSync(resolve('.github/agents/harness-push-rules.ts'), 'utf8')).not.toContain("from 'yaml'");
});

// Against a local origin, as the push job sees it: a fresh clone of main and
// the work job's bundle.
test.describe('reading the bundle’s workflows', () => {
  let root: string;
  let origin: string;
  const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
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
    git(dir, 'commit', '-qm', `${file} (#651)`);
  };
  const bundleOf = (work: string) => {
    const out = join(root, `out-${Math.random()}`);
    writeFileSync(out, '');
    // #1161: every builder's bundle is builder-push.ts's.
    const r = spawnSync(process.execPath, [resolve('.github/agents/builder-push.ts'), 'bundle'], { cwd: work, encoding: 'utf8', env: { ...process.env, GITHUB_OUTPUT: out, TICKET: '651', MODE: 'build' } });
    expect(r.status, r.stderr).toBe(0);
    return join(work, '.site-agent/push.bundle');
  };

  test.beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'harness-push-wf-'));
    origin = join(root, 'origin.git');
    git(root, 'init', '-q', '--bare', '-b', 'main', origin);
    const seed = clone('seed');
    commit(seed, '.github/workflows/ci.yml', wf(PR, '  contents: read\n'));
    commit(seed, '.github/workflows/dispatch.yml', wf('on: workflow_dispatch\n', '  issues: write\n'));
    git(seed, 'push', '-q', 'origin', 'HEAD:main');
  });
  test.afterEach(() => rmSync(root, { recursive: true, force: true }));

  test('a bundle adding contents: write to a pull_request workflow is refused', () => {
    const work = clone('work');
    git(work, 'checkout', '-qb', '651-x');
    commit(work, '.github/workflows/ci.yml', wf(PR, '  contents: write\n'));
    const bundle = bundleOf(work);
    const files = bundleWorkflowFiles('651-x', bundle, clone('push'));
    expect(files.map((f) => f.path).sort()).toEqual(['.github/workflows/ci.yml', '.github/workflows/dispatch.yml']);
    expect(workflowRefusals(files)).toEqual([{ path: '.github/workflows/ci.yml', grants: ['contents'] }]);
  });

  test('a bundle that leaves main’s grants as they are passes', () => {
    const work = clone('work');
    git(work, 'checkout', '-qb', '651-x');
    commit(work, '.github/workflows/ci.yml', wf(PR, '  contents: read\n  actions: read\n'));
    // #1187: a new grant counts whatever the trigger, so dispatch.yml keeps main's.
    commit(work, '.github/workflows/dispatch.yml', wf('on: workflow_dispatch\n', '  issues: write\n  contents: read\n'));
    commit(work, 'README.md', 'x\n');
    expect(workflowRefusals(bundleWorkflowFiles('651-x', bundleOf(work), clone('push')))).toEqual([]);
  });

  test('a new workflow file with a write grant on push is refused', () => {
    const work = clone('work');
    git(work, 'checkout', '-qb', '651-x');
    commit(work, '.github/workflows/new.yaml', wf('on: push\n', '', '      actions: write\n'));
    expect(workflowRefusals(bundleWorkflowFiles('651-x', bundleOf(work), clone('push')))).toEqual([{ path: '.github/workflows/new.yaml', grants: ['actions'] }]);
  });

  test('a bundle adding a pull_request trigger to main’s workflow_dispatch file with issues: write is refused (#693)', () => {
    const work = clone('work');
    git(work, 'checkout', '-qb', '651-x');
    commit(work, '.github/workflows/dispatch.yml', wf('on: [workflow_dispatch, pull_request]\n', '  issues: write\n'));
    expect(workflowRefusals(bundleWorkflowFiles('651-x', bundleOf(work), clone('push')))).toEqual([{ path: '.github/workflows/dispatch.yml', grants: ['issues'], triggers: ['pull_request'] }]);
  });
});
