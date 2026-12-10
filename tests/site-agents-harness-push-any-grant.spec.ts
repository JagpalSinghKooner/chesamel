import { test, expect } from '@playwright/test';
import { newWriteGrants, refusalWhy, workflowRefusals } from '../.github/agents/harness-push-workflows';

// #1187 (security review #1134, finding L9): the push job used to refuse a new
// write grant only on a workflow whose triggers run on the branch's own code
// (BRANCH_CODE_TRIGGERS). A trigger off that list (`deployment`, `workflow_run`,
// `workflow_dispatch`, ...) can still run the branch's copy, so any workflow on
// the branch that grants a write `main`'s copy doesn't is refused, whatever its
// triggers.

const wf = (on: string, perms = '', jobPerms = '') =>
  `name: X\n${on}${perms ? `permissions:\n${perms}` : ''}jobs:\n  a:\n    runs-on: ubuntu-latest\n${jobPerms ? `    permissions:\n${jobPerms}` : ''}    steps:\n      - run: echo hi\n`;
const P = '.github/workflows/x.yml';

test('a new deployment-triggered workflow with contents: write is refused', () => {
  expect(newWriteGrants({ path: P, branch: wf('on: deployment\n', '  contents: write\n'), main: null })).toEqual({ path: P, grants: ['contents'] });
  expect(newWriteGrants({ path: P, branch: wf('on:\n  deployment:\n', '', '      contents: write\n'), main: null })).toEqual({ path: P, grants: ['contents'] });
});

test('a write grant is refused whatever the trigger, in each of on:’s shapes', () => {
  for (const trigger of ['deployment', 'deployment_status', 'workflow_dispatch', 'workflow_run', 'pull_request_target', 'repository_dispatch', 'issues', 'schedule', 'release']) {
    for (const on of [`on: ${trigger}\n`, `on: [${trigger}]\n`, `on:\n  ${trigger}:\n`]) {
      expect(newWriteGrants({ path: P, branch: wf(on, '  contents: write\n'), main: null }), on).toEqual({ path: P, grants: ['contents'] });
      expect(newWriteGrants({ path: P, branch: wf(on, '', '      issues: write\n'), main: wf(on) }), on).toEqual({ path: P, grants: ['issues'] });
    }
  }
});

test('a workflow with no readable trigger is refused for a new write grant too', () => {
  expect(newWriteGrants({ path: P, branch: wf('', '  contents: write\n'), main: null })).toEqual({ path: P, grants: ['contents'] });
  expect(newWriteGrants({ path: P, branch: `name: X\npermissions: write-all\njobs: {}\n`, main: null })).toEqual({ path: P, grants: ['write-all'] });
});

test('a grant main’s copy already gives is still allowed, whatever the trigger', () => {
  const same = wf('on: deployment\n', '  contents: write\n');
  expect(newWriteGrants({ path: P, branch: same, main: same })).toBeNull();
  expect(newWriteGrants({ path: P, branch: wf('on: workflow_dispatch\n', '', '      contents: write\n'), main: wf('on: workflow_dispatch\n', '  contents: write\n') })).toBeNull();
  expect(newWriteGrants({ path: P, branch: wf('on: workflow_run\n', '  contents: write\n'), main: `name: X\non: workflow_run\npermissions: write-all\njobs: {}\n` })).toBeNull();
  // No write at all: nothing to refuse.
  expect(newWriteGrants({ path: P, branch: wf('on: deployment\n', '  contents: read\n'), main: null })).toBeNull();
});

test('the stop comment doesn’t claim a non-branch trigger runs on the branch’s own code', () => {
  const refusals = workflowRefusals([{ path: P, branch: wf('on: deployment\n', '  contents: write\n'), main: null }]);
  const why = refusalWhy(refusals);
  expect(why).toContain('`.github/workflows/x.yml`');
  expect(why).toContain('`contents: write`');
  expect(why).not.toContain("runs on the branch's own code and grants");
  expect(why).toContain('#1187');
  expect(why).toContain('Nothing is pushed');
});

// The Project Manager's answer of 10 Dec 2026: any trigger a branch adds to
// `main`'s copy, not only BRANCH_CODE_TRIGGERS, stops `main`'s grants counting
// for that file (#693's rule, widened).
test('adding any trigger to a main workflow that already grants writes is refused', () => {
  const main = wf('on: workflow_dispatch\n', '  contents: write\n');
  for (const trigger of ['deployment', 'deployment_status', 'workflow_run', 'pull_request_target', 'repository_dispatch', 'issues', 'schedule', 'release']) {
    for (const on of [`on: [workflow_dispatch, ${trigger}]\n`, `on:\n  workflow_dispatch:\n  ${trigger}:\n`]) {
      expect(newWriteGrants({ path: P, branch: wf(on, '  contents: write\n'), main }), on).toEqual({ path: P, grants: ['contents'], triggers: [trigger] });
    }
  }
  // write-all on main covers nothing once any trigger is added.
  expect(newWriteGrants({ path: P, branch: `name: X\non: [workflow_dispatch, deployment]\npermissions: write-all\njobs: {}\n`, main: `name: X\non: workflow_dispatch\npermissions: write-all\njobs: {}\n` })).toEqual({ path: P, grants: ['write-all'], triggers: ['deployment'] });
  // Replacing main's trigger with another adds one too.
  expect(newWriteGrants({ path: P, branch: wf('on: deployment\n', '  contents: write\n'), main })).toEqual({ path: P, grants: ['contents'], triggers: ['deployment'] });
});

test('an added trigger is allowed when the file grants no writes, and a trigger main already has adds nothing', () => {
  expect(newWriteGrants({ path: P, branch: wf('on: [workflow_dispatch, deployment]\n', '  contents: read\n'), main: wf('on: workflow_dispatch\n', '  contents: read\n') })).toBeNull();
  expect(newWriteGrants({ path: P, branch: wf('on:\n  workflow_run:\n    workflows: [CI]\n', '  contents: write\n'), main: wf('on: workflow_run\n', '  contents: write\n') })).toBeNull();
  expect(newWriteGrants({ path: P, branch: wf('on: deployment\n', '  contents: write\n'), main: wf('on: [deployment, workflow_dispatch]\n', '  contents: write\n') })).toBeNull();
});

test('the stop comment names any added trigger without claiming it runs on the branch’s own code', () => {
  const why = refusalWhy([{ path: P, grants: ['contents'], triggers: ['deployment'] }]);
  expect(why).toContain('`deployment`');
  expect(why).toContain('`contents: write`');
  expect(why).not.toContain("runs on the branch's own code");
  expect(why).toContain('Nothing is pushed');
});
